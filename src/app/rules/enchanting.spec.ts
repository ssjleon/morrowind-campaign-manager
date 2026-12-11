import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import spellsJson from '../../../public/data/spells.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, CustomEnchantment, ItemsData, SpellsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import { parseDice } from './dice-expression';
import {
  ammoPieces,
  averageRoll,
  customEntry,
  dieSizesUpTo,
  enchantableProblem,
  enchantDC,
  enchantFeatures,
  enchantmentText,
  enchantUses,
  fullChargeFor,
  fullChoice,
  kindOptions,
  constantMinSoul,
  MASTER_ARTIFICER_BONUS,
  makerSaveDC,
  makerSpellAttack,
  nameProblem,
  readDC,
  scaledSpell,
  scaleFactor,
  spellCost,
  spellFitProblem,
  suggestedName,
  totalCost,
} from './enchanting';

const catalog = indexCatalog(
  buildCatalog(
    weaponsJson as WeaponsData,
    armorJson as ArmorData,
    itemsJson as unknown as ItemsData,
  ),
);
const item = (id: string) => catalog.get(id)!;
const spells = (spellsJson as SpellsData).spells;
const spellsById = new Map(spells.map((s) => [s.id, s]));
const spell = (id: string) => spellsById.get(id)!;

describe('the Armory worked example', () => {
  // Int 16 (+3), proficient in Enchant (+2), Mother's Kiss (Apprentice, 11 magicka) on an
  // Expensive Ring with a Scamp (100): cost 33, uses 3, DC 12, d20 + 5 needs 7.
  const ring = item('expensive-ring');
  const kiss = spell('mothers-kiss');
  const maker = { intMod: 3, proficiencyBonus: 2, proficientInEnchant: true };

  it('fits: an Expensive Ring holds Apprentice spells', () => {
    expect(enchantableProblem(ring)).toBeNull();
    expect(spellFitProblem(ring, kiss, 'used')).toBeNull();
  });

  it('costs 33 per use, giving 3 uses from a Scamp', () => {
    const cost = totalCost([{ spell: kiss, choice: fullChoice(kiss, 'used') }], 'used');
    expect(cost).toEqual({ cost: 33 });
    expect(enchantUses('used', fullChargeFor(100, 33, false), 33)).toBe(3);
  });

  it('has DC 12, and the check is d20 + 5: a 7 or more succeeds', () => {
    const dc = enchantDC({ levelRank: kiss.levelRank, kind: 'used', secondSpell: false });
    expect(dc).toBe(12);
    const bonus = maker.intMod + maker.proficiencyBonus;
    expect(bonus).toBe(5);
    expect(dc - bonus).toBe(7);
  });

  it("sets the maker's save DC and spell attack: 8 + 2 + 3 = 13, +5", () => {
    expect(makerSaveDC(maker)).toBe(13);
    expect(makerSpellAttack(maker)).toBe(5);
    expect(makerSaveDC({ ...maker, proficientInEnchant: false })).toBe(11);
    expect(makerSpellAttack({ ...maker, proficientInEnchant: false })).toBe(3);
  });

  it('scaled down to 2d6: cost 22, 4 uses (the log example)', () => {
    const choice = { ...fullChoice(kiss, 'used'), magnitude: '2d6' };
    const cost = totalCost([{ spell: kiss, choice }], 'used');
    expect(cost).toEqual({ cost: 22 });
    expect(enchantUses('used', 100, 22)).toBe(4);
  });
});

describe('item capacity', () => {
  it('refuses spells above what the item holds', () => {
    expect(spellFitProblem(item('common-ring'), spell('mothers-kiss'), 'used')).toBe(
      'Common Ring holds Novice spells at most (Mother’s Kiss is Apprentice)',
    );
  });

  it('lets blank parchment hold a spell of any level', () => {
    const master = spells.find((s) => s.levelRank === 5)!;
    expect(spellFitProblem(item('blank-parchment'), master, 'scroll')).toBeNull();
  });

  it('refuses items that are already enchanted or take no enchantments', () => {
    expect(enchantableProblem(item('firebite-club'))).toBe('Firebite Club is already enchanted');
    expect(enchantableProblem(item('petty-soul-gem'))).toBe("Petty Soul Gem can't be enchanted");
  });
});

describe('kinds', () => {
  const ok = (id: string, soul: number) =>
    kindOptions(item(id), soul)
      .filter((k) => k.ok)
      .map((k) => k.kind);

  it('weapons: Strikes and Used', () => {
    expect(ok('iron-longsword', 100)).toEqual(['strikes', 'used']);
  });

  it('ammunition: Strikes only', () => {
    expect(ok('steel-arrow', 100)).toEqual(['strikes']);
    expect(kindOptions(item('steel-arrow'), 100)[1].reason).toMatch(/Strikes only/);
  });

  it('armor, shields and clothing: Used, and Constant with a soul of 400 or more', () => {
    expect(ok('expensive-ring', 399)).toEqual(['used']);
    expect(ok('expensive-ring', 400)).toEqual(['used', 'constant']);
    expect(ok('iron:cuirass', 400)).toEqual(['used', 'constant']);
    expect(kindOptions(item('expensive-ring'), 100)[2].reason).toBe(
      'Constant needs a soul of 400 or more (this one is 100)',
    );
  });

  it('blank parchment: a scroll, nothing else', () => {
    expect(ok('blank-parchment', 30)).toEqual(['scroll']);
  });

  it('Constant takes only spells on yourself that last; Strikes none on yourself', () => {
    expect(spellFitProblem(item('daedric:helm'), spell('feather'), 'constant')).toBeNull();
    expect(spellFitProblem(item('daedric:helm'), spell('mothers-kiss'), 'constant')).toMatch(
      /lasts a duration/,
    );
    expect(spellFitProblem(item('iron-longsword'), spell('feather'), 'strikes')).toMatch(
      /not a spell on yourself/,
    );
  });
});

describe('scaling down (strength and duration)', () => {
  it('offers the die sizes up to the spell’s own', () => {
    expect(dieSizesUpTo(12)).toEqual([4, 6, 8, 10, 12]);
    expect(dieSizesUpTo(6)).toEqual([4, 6]);
  });

  it('uses the chosen average roll ÷ the spell’s average roll', () => {
    const firebite = spell('firebite'); // 1d12, 6 magicka: 18 at full
    expect(spellCost(firebite, 1)).toBe(18);
    const d8 = scaleFactor(
      firebite,
      { spellId: 'firebite', magnitude: '1d8', duration: null },
      'strikes',
    );
    expect(d8).toEqual({ factor: averageRoll(parseDice('1d8')) / averageRoll(parseDice('1d12')) });
    expect(spellCost(firebite, (d8 as { factor: number }).factor)).toBe(13); // 18 × 4.5/6.5 = 12.46.. → 13
  });

  it('scales fixed amounts and rounds: Feather 10 of 20 points for 5 of 10 rounds = a quarter', () => {
    const feather = spell('feather');
    const f = scaleFactor(feather, { spellId: 'feather', magnitude: 10, duration: 5 }, 'used');
    expect(f).toEqual({ factor: 0.25 });
    expect(spellCost(feather, 0.25)).toBe(Math.max(1, Math.ceil(feather.magicka * 3 * 0.25)));
  });

  it('scales rolled durations by their dice', () => {
    const resist = spell('resist-fire'); // 1d6 rounds
    const f = scaleFactor(
      resist,
      { spellId: 'resist-fire', magnitude: null, duration: '1d4' },
      'used',
    );
    expect(f).toEqual({ factor: 2.5 / 3.5 });
  });

  it('never goes above the spell', () => {
    const kiss = spell('mothers-kiss');
    expect(
      scaleFactor(kiss, { spellId: kiss.id, magnitude: '4d6', duration: null }, 'used'),
    ).toEqual({
      problem: 'Mother’s Kiss: strength from 1 up to 3d6',
    });
    expect(
      'problem' in
        scaleFactor(kiss, { spellId: kiss.id, magnitude: '3d8', duration: null }, 'used'),
    ).toBe(true);
    const feather = spell('feather');
    expect(
      'problem' in
        scaleFactor(feather, { spellId: 'feather', magnitude: 21, duration: 10 }, 'used'),
    ).toBe(true);
    expect(
      'problem' in
        scaleFactor(feather, { spellId: 'feather', magnitude: 20, duration: 11 }, 'used'),
    ).toBe(true);
    expect(
      'problem' in scaleFactor(feather, { spellId: 'feather', magnitude: 0, duration: 10 }, 'used'),
    ).toBe(true);
  });

  it('gives Constant no duration (always on)', () => {
    const feather = spell('feather');
    expect(fullChoice(feather, 'constant').duration).toBeNull();
    expect(scaleFactor(feather, fullChoice(feather, 'constant'), 'constant')).toEqual({
      factor: 1,
    });
  });

  it('costs at least 1', () => {
    expect(spellCost(spell('feather'), 0.001)).toBe(1);
  });

  it('adds the costs of two spells', () => {
    const a = spell('firebite');
    const b = spell('frostbite');
    expect(
      totalCost(
        [
          { spell: a, choice: fullChoice(a, 'strikes') },
          { spell: b, choice: fullChoice(b, 'strikes') },
        ],
        'strikes',
      ),
    ).toEqual({ cost: a.magicka * 3 + b.magicka * 3 });
  });

  it('rolls the scaled dice when cast', () => {
    const scaled = scaledSpell(spell('firebite'), {
      spellId: 'firebite',
      magnitude: '1d8',
      duration: null,
    });
    expect(scaled.damage[0].dice).toBe('1d8');
    const viper = spell('viperbolt'); // 1d10 then 1d6, 2 rounds
    const half = scaledSpell(viper, { spellId: viper.id, magnitude: '1d6', duration: 1 });
    expect(half.damage.map((d) => d.dice)).toEqual(['1d6', '1d4']);
    expect(half.durationTurns).toBe(1);
  });
});

describe('uses, charge and the check', () => {
  it('a scroll has exactly one use, and needs charge for it', () => {
    expect(enchantUses('scroll', 30, 18)).toBe(1);
    expect(enchantUses('scroll', 10, 18)).toBe(0);
    expect(enchantUses('constant', 400, 30)).toBeNull();
    expect(enchantUses('used', 10, 33)).toBe(0);
  });

  it('Master Enchanter adds one use worth of charge', () => {
    expect(fullChargeFor(100, 33, true)).toBe(133);
    expect(enchantUses('used', 133, 33)).toBe(4);
  });

  it('sets the Enchant DC by level, +4 Constant, +4 a second spell, -2 a scroll', () => {
    expect(
      [1, 2, 3, 4, 5].map((r) => enchantDC({ levelRank: r, kind: 'used', secondSpell: false })),
    ).toEqual([10, 12, 14, 16, 18]);
    expect(enchantDC({ levelRank: 1, kind: 'constant', secondSpell: false })).toBe(14);
    expect(enchantDC({ levelRank: 2, kind: 'used', secondSpell: true })).toBe(16);
    expect(enchantDC({ levelRank: 1, kind: 'scroll', secondSpell: false })).toBe(8);
    expect(enchantDC({ levelRank: 3, kind: 'scroll', secondSpell: true })).toBe(16);
    expect(readDC(3)).toBe(14);
  });

  it('enchants as many pieces of ammunition as the soul gives uses', () => {
    expect(ammoPieces(3, 20)).toBe(3);
    expect(ammoPieces(30, 12)).toBe(12);
  });

  it('reads the class features by name', () => {
    expect(enchantFeatures(['Steady Hands', 'Soul Saver'])).toEqual({
      steadyHands: true,
      artificer: false,
      soulSaver: true,
      masterEnchanter: false,
      deepCharge: false,
      overchargeItem: false,
      lesserBindings: false,
      masterArtificer: false,
    });
  });
});

describe('Enchanter features (batch 5)', () => {
  it("Deep Charge: half again the soul's value (a Scamp's 100 becomes 150)", () => {
    expect(fullChargeFor(100, 33, false, true)).toBe(150);
    expect(fullChargeFor(75, 10, false, true)).toBe(112);
    // With Master Enchanter's extra use too.
    expect(fullChargeFor(100, 33, true, true)).toBe(183);
  });

  it('Lesser Bindings: Constant from a soul of 200 instead of 400', () => {
    const constant = (soul: number, min?: number) =>
      kindOptions(item('expensive-ring'), soul, min).find((k) => k.kind === 'constant')!;
    expect(constant(250).ok).toBe(false);
    expect(constant(250, constantMinSoul({ lesserBindings: true })).ok).toBe(true);
    expect(constant(150, constantMinSoul({ lesserBindings: true })).reason).toBe(
      'Constant needs a soul of 200 or more (this one is 150)',
    );
  });

  it("Master Artificer: made items' DC and spell attack +2", () => {
    const maker = { intMod: 3, proficiencyBonus: 6, proficientInEnchant: true };
    expect(makerSaveDC({ ...maker, bonus: MASTER_ARTIFICER_BONUS })).toBe(19);
    expect(makerSpellAttack({ ...maker, bonus: MASTER_ARTIFICER_BONUS })).toBe(11);
  });
});

describe('names', () => {
  it('needs 1 to 40 characters', () => {
    expect(nameProblem('  ')).toBe('Give the item a name');
    expect(nameProblem('Ring of Mending')).toBeNull();
    expect(nameProblem('x'.repeat(41))).toMatch(/40 characters/);
  });

  it('suggests "Expensive Ring of Mother’s Kiss" and "Scroll of Firebite"', () => {
    expect(suggestedName(item('expensive-ring'), [spell('mothers-kiss')], 'used')).toBe(
      'Expensive Ring of Mother’s Kiss',
    );
    expect(suggestedName(item('blank-parchment'), [spell('firebite')], 'scroll')).toBe(
      'Scroll of Firebite',
    );
    expect(
      suggestedName(item('expensive-ring'), [spell('firebite'), spell('frostbite')], 'used').length,
    ).toBeLessThanOrEqual(40);
  });
});

describe('the made item', () => {
  const ring: CustomEnchantment = {
    kind: 'used',
    spells: [{ spellId: 'mothers-kiss', magnitude: '2d6', duration: null }],
    fullCharge: 100,
    costPerUse: 22,
    saveDC: 13,
    spellAttack: 5,
  };

  it('keeps the base item under the custom name, with the enchantment', () => {
    const entry = customEntry(item('expensive-ring'), 'doc-1', 'Ring of Mending', ring, spellsById);
    expect(entry).toMatchObject({
      id: 'custom:doc-1',
      name: 'Ring of Mending',
      baseName: 'Expensive Ring',
      clothingSlot: 'ring',
      enchantCapacity: null,
      enchantment: {
        kind: 'used',
        charge: 100,
        costPerUse: 22,
        uses: 4,
        saveDC: 13,
        spellAttack: 5,
      },
    });
    expect(entry.enchantment!.text).toBe('Action: Mother’s Kiss (2d6).');
    expect(enchantmentText('strikes', [])).toBe('On a hit: .');
  });

  it('rolls a made Used item: healing at the chosen strength, damage after its spell attack', () => {
    const mending = customEntry(
      item('expensive-ring'),
      'doc-1',
      'Ring of Mending',
      ring,
      spellsById,
    );
    expect(mending.enchantment!.usedDice).toEqual([{ dice: '2d6', type: 'Mother’s Kiss' }]);
    const fire = customEntry(
      item('expensive-ring'),
      'doc-3',
      'Ring of Fire',
      { ...ring, spells: [{ spellId: 'firebite', magnitude: '1d8', duration: null }] },
      spellsById,
    );
    expect(fire.enchantment!.usedDice).toEqual([{ dice: '1d8', type: 'fire', onHit: true }]);
    expect(fire.enchantment!.strikeDamage).toBeNull();
  });

  it("makes a homemade scroll with the maker's DC and spell attack", () => {
    const scroll = customEntry(
      item('blank-parchment'),
      'doc-2',
      'Scroll of Firebite',
      {
        ...ring,
        kind: 'scroll',
        spells: [{ spellId: 'firebite', magnitude: '1d8', duration: null }],
      },
      spellsById,
    );
    expect(scroll.category).toBe('scroll');
    expect(scroll.scroll).toEqual({
      spellId: 'firebite',
      readDC: 10,
      saveDC: 13,
      spellAttack: 5,
      spells: [{ spellId: 'firebite', magnitude: '1d8', duration: null }],
    });
    expect(scroll.stackable).toBe(false);
  });
});
