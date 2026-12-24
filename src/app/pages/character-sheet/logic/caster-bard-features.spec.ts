import { Character, InventoryItem, KnownSpell, LevelEntry, WithId } from '../../../models';
import { itemUses } from '../../../rules/enchantment';
import { automated } from '../../../rules/features';
import { learnerOf, learnPrice, learnSpell } from '../../spellbook/logic/spell-actions';
import { buy, longRestCharges, magickaRecharge, magickaToFill, useCharge } from './armory-actions';
import { deriveSheet, SheetState, SheetView } from './derive';
import { hoardScroll, PARCHMENT_ID } from './enchanting';
import { useFeature } from './feature-actions';
import { fullCatalog, historyTo, item, sheetData, stateOf, testCharacter } from './testing';

/** Sorcerer, Spellsword, Necromancer, Enchanter, Bard and tales, Archer (batch 5). */

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

function of(
  classId: string,
  level: number,
  picks: Record<number, Partial<LevelEntry>> = {},
  overrides: Partial<Character> = {},
): WithId<Character> {
  const cls = sheetData.classes.find((c) => c.id === classId)!;
  const { fixed, choose, options } = cls.skillProficiencies;
  const chosen = options.slice(0, choose);
  return testCharacter(
    {
      classId,
      chosenSkillProficiencies: chosen,
      fightingStyle:
        cls.levelOneChoice?.kind === 'fightingStyle' ? cls.levelOneChoice.options[0].name : null,
      expertiseSkillIds:
        cls.levelOneChoice?.kind === 'expertise' ? [...fixed, ...chosen].slice(0, 2) : [],
    },
    { level, levelHistory: historyTo(level, picks), ...overrides },
  );
}

const viewOf = (
  c: Character,
  items: WithId<InventoryItem>[] = [],
  state: SheetState = stateOf(c),
): SheetView => deriveSheet(c, state, items, sheetData, fullCatalog);
const get = (id: string) => fullCatalog.get(id)!;
const known = (...ids: string[]): KnownSpell[] =>
  ids.map((spellId) => ({ spellId, source: 'added' }));

describe("Trader's Eye (Bard tale)", () => {
  const tale = sheetData.classes
    .find((c) => c.id === 'bard')!
    .tales!.find((t) => t.effect.modifiers?.some((m) => m.type === 'priceDiscount'))!;
  const trader = of('bard', 6, { 3: { tale: 'Loremaster' }, 6: { tale: tale.name } });

  it('Armory: 10% off the total, rounded down (55 -> 49), in the log line', () => {
    const view = viewOf(trader);
    expect(view.priceDiscount).toEqual({ percent: 10, label: tale.name });
    const sword = get('steel-longsword');
    const result = ok(buy(sword, 1, 1000, 'Lyra', view.priceDiscount));
    const expected = Math.floor((sword.price! * 90) / 100);
    expect(result.commit.gold).toBe(1000 - expected);
    expect(result.commit.log.text).toBe(
      `Lyra bought ${sword.name} (${expected} gold, ${tale.name} -10%)`,
    );
    expect(viewOf(of('bard', 6)).priceDiscount).toBeNull();
  });

  it('Spellbook: Buy costs 10% less', () => {
    const learner = learnerOf(trader, {
      classes: sheetData.classes,
      casterTracks: sheetData.casterTracks,
    })!;
    const fleabite = sheetData.spells.spells.find((s) => s.id === 'fleabite')!;
    expect(learnPrice(fleabite, learner)).toBe(Math.floor((fleabite.price * 90) / 100));
    const learned = ok(
      learnSpell(fleabite, learner, { knownSpells: [], gold: 500 }, 'buy', 'Lyra'),
    ).learned;
    expect(learned.gold).toBe(500 - learnPrice(fleabite, learner));
  });
});

describe('Enchanter (batch 5)', () => {
  const enchanter = (level: number) => of('sorcerer', level, { 3: { subclassId: 'enchanter' } });

  it('Overcharge Item: a Used enchantment spends two uses at once', () => {
    const entry = [...fullCatalog.values()].find(
      (e) => e.enchantment?.kind === 'used' && e.enchantment.charge,
    )!;
    const doc = item(entry.id, { equipped: true });
    const once = ok(useCharge(entry, doc, 'Mira'));
    const twice = ok(useCharge(entry, doc, 'Mira', 'dice'));
    expect(twice.commit.log.text).toContain('overcharged');
    const left = (r: typeof once) => /\((\d+)\//.exec(r.commit.log.text)![1];
    expect(Number(left(once)) - Number(left(twice))).toBe(1);
  });

  it('Scroll Hoard: a free scroll of a known spell up to Journeyman, fading at the long rest', () => {
    const c = { ...enchanter(17), knownSpells: known('summon-ancestral-ghost') };
    const view = viewOf(c);
    const hoard = view.features.find((f) => f.id === 'scroll-hoard')!;
    expect(hoard.automated).toBe(true);
    expect(hoard.freeCastSpells.map((s) => s.id)).toContain('summon-ancestral-ghost');
    const used = ok(useFeature(stateOf(c), view, hoard.key, { spellId: 'summon-ancestral-ghost' }));
    expect(used.state.powerUses[hoard.key]).toBe(1);

    const spell = sheetData.spells.spells.find((s) => s.id === 'summon-ancestral-ghost')!;
    const scroll = hoardScroll(spell, {
      intMod: 3,
      proficiencyBonus: 6,
      proficientInEnchant: true,
    });
    expect(scroll).toMatchObject({
      catalogId: PARCHMENT_ID,
      acquiredBy: 'added',
      customName: spell.name,
      fades: true,
      customEnchantment: { kind: 'scroll', saveDC: 17, spellAttack: 9 },
    });

    const faded = { ...item(PARCHMENT_ID), ...scroll, id: 'hoard-1' };
    const rest = longRestCharges([faded], (i) => fullCatalog.get(i.catalogId), false);
    expect(rest).toEqual({
      commit: {
        remove: ['hoard-1'],
        log: expect.objectContaining({ text: 'Long rest: 1 Scroll Hoard scroll faded' }),
      },
    });
  });

  it('Master Artificer can only be used from Enchant…', () => {
    const view = viewOf(enchanter(19));
    expect(view.features.find((f) => f.id === 'master-artificer')!.problem).toMatch(
      /when you enchant/,
    );
  });
});

describe('Master Enchanter (Bard tale): recharging with magicka', () => {
  it('3 charge per magicka point, only what fills it', () => {
    const entry = [...fullCatalog.values()].find(
      (e) => e.enchantment?.kind === 'used' && (e.enchantment.charge ?? 0) >= 30,
    )!;
    const uses = itemUses(entry, item(entry.id))!;
    const full = uses.kind === 'charge' ? uses.full : 0;
    const doc = item(entry.id, { charge: full - 10 });
    expect(magickaToFill(entry, doc)).toBe(4);
    const result = ok(magickaRecharge(entry, doc, 20, 30, 'Lyra'));
    expect(result.spent).toBe(4);
    expect(result.commit.update![0].change).toMatchObject({ charge: null });
    expect(magickaRecharge(entry, doc, 4, 3, 'Lyra')).toEqual({
      problem: 'Not enough magicka (needs 4, you have 3)',
    });
    expect(magickaRecharge(entry, item(entry.id), 4, 30, 'Lyra')).toEqual({
      problem: `${entry.name} is fully charged`,
    });
  });
});

describe('what the Classes texts promise', () => {
  it('Deadeye: 19-20 with a bow, 18-20 with a Keen one', () => {
    const c = of('archer', 18);
    const bow = fullCatalog.get('long-bow')!;
    const keen = { ...bow, weapon: { ...bow.weapon!, properties: ['Keen' as const] } };
    const held = [item('long-bow', { equipped: true })];
    const critMin = (catalog: typeof fullCatalog) =>
      deriveSheet(c, stateOf(c), held, sheetData, catalog).attacks[0].critMin;
    expect(critMin(fullCatalog)).toBe(19);
    expect(critMin(new Map([...fullCatalog, ['long-bow', keen]]))).toBe(18);
  });

  it('Command the Dead: the Conjuration Spell Save DC', () => {
    const c = {
      ...of('sorcerer', 11, { 3: { subclassId: 'necromancer' } }),
      knownSpells: known('fleabite', 'command-creature', 'turn-undead'),
    };
    const view = viewOf(c);
    const dc = view.features.find((f) => f.name === 'Command the Dead')!.dcs[0];
    const conjuration = view.spells.find((s) => s.spell.school === 'Conjuration' && s.saveDC);
    expect(conjuration, 'a Conjuration spell with a save').toBeDefined();
    expect(dc.value).toBe(conjuration!.saveDC);
  });

  it('Learned: spells of the extra school are cast without the proficiency bonus', () => {
    const c = {
      ...of('bard', 10, { 10: { choices: { 'learned-school': ['Destruction'] } } }),
      knownSpells: known('fleabite'),
    };
    const spell = viewOf(c).spells[0];
    expect(spell.tooHigh).toBeNull();
    expect(spell.proficient).toBe(false);
    const parts = [...(spell.hitParts ?? []), ...(spell.saveDCParts ?? [])];
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.some((p) => p.label.startsWith('Prof') && p.value !== 0)).toBe(false);
  });

  it('level 1 Expertise is picked from skills without weapon skills', () => {
    const weapons = new Set(sheetData.weapons.weapons.map((w) => w.skill.toLowerCase()));
    for (const cls of sheetData.classes.filter((c) => c.levelOneChoice?.kind === 'expertise')) {
      const { fixed, options } = cls.skillProficiencies;
      const names = [...fixed, ...options].map((id) => id.replace(/-/g, ' '));
      expect(names.filter((n) => weapons.has(n) || n === 'hand to hand')).toEqual([]);
    }
  });
});

describe('Sorcerer and Bard passives', () => {
  it('Binder: summons last twice as long (a note on the spell)', () => {
    const c = { ...of('sorcerer', 1), knownSpells: known('summon-ancestral-ghost') };
    const ghost = viewOf(c).spells.find((s) => s.spell.id === 'summon-ancestral-ghost')!;
    expect(ghost.notes).toContain('Binder: lasts twice as long');
  });

  it('every batch 5 feature is automated now, except the in-play ones', () => {
    const not = sheetData.classes.flatMap((cls) =>
      [...cls.features, ...cls.subclasses.flatMap((s) => s.features), ...(cls.tales ?? [])].filter(
        (f) => f.effect.kind !== 'inPlay' && !automated(f.effect),
      ),
    );
    expect(not.map((f) => f.name)).toEqual([]);
  });
});
