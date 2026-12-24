import { SpellsData } from '../../../models';
import { customEntry, enchantFeatures, fullChoice } from '../../../rules/enchanting';
import { readScroll } from './armory-actions';
import { enchantPreview, enchantResult, EnchantInput } from './enchanting';
import { scrollCast } from './spell-text';
import { fullCatalog, item, sheetData } from './testing';

const spells = (sheetData.spells as SpellsData).spells;
const spellsById = new Map(spells.map((s) => [s.id, s]));
const spell = (id: string) => spellsById.get(id)!;
const get = (id: string) => fullCatalog.get(id)!;
const noFeatures = enchantFeatures([]);
const maker = { intMod: 3, proficiencyBonus: 2, proficientInEnchant: true };

function ringInput(overrides: Partial<EnchantInput> = {}): EnchantInput {
  const kiss = spell('mothers-kiss');
  return {
    gem: get('common-soul-gem'),
    gemDoc: item('common-soul-gem', { soul: 100 }),
    item: get('expensive-ring'),
    itemDocs: [item('expensive-ring', { acquiredBy: 'bought', pricePaid: 30 })],
    kind: 'used',
    spells: [{ spell: kiss, choice: { ...fullChoice(kiss, 'used'), magnitude: '2d6' } }],
    name: 'Ring of Mending',
    maker,
    features: noFeatures,
    ...overrides,
  };
}

function commitOf(result: ReturnType<typeof enchantResult>) {
  if ('problem' in result) throw new Error(result.problem);
  return result.commit;
}

describe('enchantPreview', () => {
  it('shows charge, cost, uses, the maker DC and attack, and the check DC', () => {
    expect(enchantPreview(ringInput())).toEqual({
      charge: 100,
      cost: 22,
      uses: 4,
      pieces: null,
      saveDC: 13,
      spellAttack: 5,
      dc: 12,
      problem: null,
    });
  });

  it('refuses a soul too weak for one use', () => {
    const weak = ringInput({
      gemDoc: item('petty-soul-gem', { soul: 20 }),
      gem: get('petty-soul-gem'),
    });
    expect(enchantPreview(weak).problem).toBe('The soul is too weak: 20 charge, 22 per use');
  });

  it('refuses a missing or too long name', () => {
    expect(enchantPreview(ringInput({ name: ' ' })).problem).toBe('Give the item a name');
    expect(enchantPreview(ringInput({ name: 'x'.repeat(41) })).problem).toMatch(/40 characters/);
  });

  it('adds +4 to the DC for a second spell, using the higher level', () => {
    const kiss = spell('mothers-kiss');
    const balm = spell('balynas-soothing-balm');
    const p = enchantPreview(
      ringInput({
        spells: [
          { spell: balm, choice: fullChoice(balm, 'used') },
          { spell: kiss, choice: fullChoice(kiss, 'used') },
        ],
      }),
    );
    expect(p.dc).toBe(16);
    expect(p.cost).toBe(balm.magicka * 3 + kiss.magicka * 3);
  });

  it('Master Enchanter adds a use', () => {
    const p = enchantPreview(ringInput({ features: enchantFeatures(['Master Enchanter']) }));
    expect(p.charge).toBe(122);
    expect(p.uses).toBe(5);
  });
});

describe('enchantResult', () => {
  it('on success makes the named item, takes the ring and uses the gem up, in one batch', () => {
    const input = ringInput();
    const commit = commitOf(enchantResult(input, { success: true, soulSaved: false }, 'Manami'));
    expect(commit.create).toEqual([
      {
        catalogId: 'expensive-ring',
        quantity: 1,
        equipped: false,
        acquiredBy: 'bought',
        pricePaid: 30,
        usesSpent: 0,
        charge: null,
        soul: null,
        customName: 'Ring of Mending',
        customEnchantment: {
          kind: 'used',
          spells: [{ spellId: 'mothers-kiss', magnitude: '2d6', duration: null }],
          fullCharge: 100,
          costPerUse: 22,
          saveDC: 13,
          spellAttack: 5,
        },
        brew: null,
      },
    ]);
    expect(commit.remove).toEqual([input.itemDocs[0].id, input.gemDoc.id]);
    expect(commit.log.text).toBe(
      "Manami enchanted Expensive Ring as 'Ring of Mending' with Mother’s Kiss (2d6, Used, 4 uses) - success",
    );
  });

  it('enchanting a damaged or broken item does not repair it', () => {
    for (const durability of [120, 0]) {
      const input = ringInput({
        item: get('steel:cuirass'),
        itemDocs: [item('steel:cuirass', { durability })],
      });
      const commit = commitOf(enchantResult(input, { success: true, soulSaved: false }, 'Manami'));
      expect(commit.create![0].durability).toBe(durability);
    }
  });

  it('on failure breaks the gem and keeps the ring', () => {
    const input = ringInput();
    const commit = commitOf(enchantResult(input, { success: false, soulSaved: false }, 'Manami'));
    expect(commit.create).toBeUndefined();
    expect(commit.remove).toEqual([input.gemDoc.id]);
    expect(commit.update).toEqual([]);
    expect(commit.log.kind).toBe('roll');
    expect(commit.log.text).toMatch(/- failed, the soul gem broke$/);
  });

  it("empties Azura's Star instead, on success and on failure", () => {
    const star = item('azuras-star', { soul: 400 });
    const input = ringInput({ gem: get('azuras-star'), gemDoc: star });
    for (const success of [true, false]) {
      const commit = commitOf(enchantResult(input, { success, soulSaved: false }, 'M'));
      expect(commit.update).toContainEqual({ id: star.id, change: { soul: null } });
      expect(commit.remove).not.toContain(star.id);
    }
  });

  it('Soul Saver keeps the soul after a failure', () => {
    const input = ringInput();
    const commit = commitOf(enchantResult(input, { success: false, soulSaved: true }, 'M'));
    expect(commit.remove).toEqual([]);
    expect(commit.update).toEqual([]);
    expect(commit.log.text).toMatch(/Soul Saver keeps the soul in the gem$/);
  });

  it('writes a scroll from one Blank Parchment; a failure keeps the parchment', () => {
    const firebite = spell('firebite');
    const parchments = item('blank-parchment', { quantity: 3 });
    const input = ringInput({
      item: get('blank-parchment'),
      itemDocs: [parchments],
      kind: 'scroll',
      spells: [{ spell: firebite, choice: fullChoice(firebite, 'scroll') }],
      name: 'Scroll of Firebite',
    });
    expect(enchantPreview(input)).toMatchObject({ cost: 18, uses: 1, dc: 8 });
    const done = commitOf(enchantResult(input, { success: true, soulSaved: false }, 'Manami'));
    expect(done.create![0]).toMatchObject({
      catalogId: 'blank-parchment',
      quantity: 1,
      customName: 'Scroll of Firebite',
      customEnchantment: { kind: 'scroll', saveDC: 13, spellAttack: 5 },
    });
    expect(done.update).toContainEqual({ id: parchments.id, change: { quantity: 2 } });
    expect(done.log.kind).toBe('roll');
    expect(done.log.text).toBe(
      "Manami wrote 'Scroll of Firebite' (DC 13) with Firebite (1d12, Scroll (Cast Once)) - success",
    );
    const failed = commitOf(enchantResult(input, { success: false, soulSaved: false }, 'Manami'));
    expect(failed.update).toEqual([]);
    expect(failed.remove).toEqual([input.gemDoc.id]);
  });

  it('enchants as many arrows as the soul gives uses, as one named stack', () => {
    const firebite = spell('firebite'); // 18 per use at full
    const arrows = item('steel-arrow', { quantity: 20 });
    const input = ringInput({
      item: get('steel-arrow'),
      itemDocs: [arrows],
      kind: 'strikes',
      spells: [{ spell: firebite, choice: fullChoice(firebite, 'strikes') }],
      name: 'Fire Arrows',
    });
    expect(enchantPreview(input)).toMatchObject({ uses: 5, pieces: 5 });
    const commit = commitOf(enchantResult(input, { success: true, soulSaved: false }, 'Manami'));
    expect(commit.create![0]).toMatchObject({
      catalogId: 'steel-arrow',
      quantity: 5,
      customName: 'Fire Arrows',
    });
    expect(commit.update).toContainEqual({ id: arrows.id, change: { quantity: 15 } });
    expect(commit.log.text).toMatch(/^Manami enchanted 5 × Steel Arrow as 'Fire Arrows'/);
  });

  it('refuses spells the item can’t hold, and kinds it can’t take', () => {
    const kiss = spell('mothers-kiss');
    const common = ringInput({ item: get('common-ring'), itemDocs: [item('common-ring')] });
    expect(enchantPreview(common).problem).toMatch(/holds Novice spells at most/);
    const constant = ringInput({
      kind: 'constant',
      spells: [{ spell: kiss, choice: fullChoice(kiss, 'constant') }],
    });
    expect(enchantPreview(constant).problem).toMatch(/400 or more/);
  });
});

describe('reading a homemade scroll', () => {
  it("casts with the maker's DC and spell attack, not 13 / +5", () => {
    const scroll = customEntry(
      get('blank-parchment'),
      'doc-9',
      'Scroll of Firebite',
      {
        kind: 'scroll',
        spells: [{ spellId: 'firebite', magnitude: '1d8', duration: null }],
        fullCharge: 30,
        costPerUse: 11,
        saveDC: 11,
        spellAttack: 3,
      },
      spellsById,
    );
    const doc = item('blank-parchment', {
      customName: 'Scroll of Firebite',
      customEnchantment: null,
      brew: null,
    });
    const result = readScroll(scroll, [doc], true, 'Firebite', 'Manami', false);
    if ('problem' in result) throw new Error(result.problem);
    expect(result.commit.log.text).toBe(
      'Manami read Scroll of Firebite: Firebite is cast (DC 11 / +3)',
    );
    expect(result.commit.remove).toEqual([doc.id]);
    const cast = scrollCast(spell('firebite'), scroll.scroll!);
    expect(cast.hitParts).toEqual([{ label: 'Scroll', value: 3 }]);
  });
});
