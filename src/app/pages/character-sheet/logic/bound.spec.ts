import { BoundId, Character, PlayEffect, WithId } from '../../../models';
import { BOUND, boundCheck, boundEntries, equipProblemWithBound } from '../../../rules/bound';
import { CatalogIndex } from '../../../rules/catalog';
import { sumParts } from '../../../rules/roll-parts';
import { castSpell, removeEffect, takeLongRest } from './actions';
import { useCharge } from './armory-actions';
import { deriveSheet, SheetState } from './derive';
import {
  addGains,
  boundIdsOf,
  EffectGain,
  EffectTools,
  gainsOfSpells,
  gainsOfUse,
  withCastGains,
  withItemGains,
} from './spell-effects';
import {
  fullCatalog,
  historyTo,
  item,
  itemsData,
  sheetData,
  stateOf,
  testCharacter,
  testWarrior,
} from './testing';

let ids = 0;
const tools: EffectTools = { roll: () => 1, newId: () => `e${++ids}` };
const warrior = testWarrior();
const mage = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
type Items = ReturnType<typeof item>[];
const view = (
  state: SheetState,
  items: Items = [],
  who: WithId<Character> = warrior,
  catalog: CatalogIndex = fullCatalog,
) => deriveSheet(who, state, items, sheetData, catalog);
const worn = (id: string, docId = id) => ({ ...item(id, { equipped: true }), id: docId });
const gain = (bound: BoundId): EffectGain => ({
  kind: 'bound',
  bound,
  source: BOUND[bound].name,
  duration: '4 rounds',
});
function on(state: SheetState, ...bound: BoundId[]): SheetState {
  const added = addGains(state, bound.map(gain), tools);
  if ('problem' in added) throw new Error(added.problem);
  return { ...state, effects: added.effects };
}
function done(result: { state: SheetState } | { problem: string }): SheetState {
  if ('problem' in result) throw new Error(result.problem);
  return result.state;
}
const base = stateOf(warrior);
const spell = (id: string) => sheetData.spells.spells.find((s) => s.id === id)!;
const attack = (v: ReturnType<typeof view>, name: string) =>
  v.attacks.find((a) => a.weapon.name === name)!;

const SET = ['cuirass', 'helm', 'pauldron', 'greaves', 'boots'].map((s) => worn(`iron:${s}`));
const GEAR: Items = [
  ...SET,
  worn('iron:pauldron', 'p2'),
  worn('iron-longsword'),
  worn('iron-shield'),
];

describe('bound equipment: the Spellbook’s 8 spells', () => {
  it('every bound spell is known, with unenchanted Daedric stats and no weight', () => {
    const spells = sheetData.spells.spells.filter((s) => s.group === 'Bound Equipment');
    expect(spells).toHaveLength(8);
    for (const s of spells) {
      const gains = gainsOfSpells([s]);
      expect(gains, s.id).toMatchObject([{ kind: 'bound', duration: '4 rounds' }]);
      for (const e of boundEntries(boundIdsOf(gains)[0], fullCatalog)) {
        expect(e).toMatchObject({ weight: 0, price: null, durability: null, enchantment: null });
      }
    }
  });

  const WEAPONS: [BoundId, string][] = [
    ['battle-axe', 'daedric-battle-axe'],
    ['dagger', 'daedric-tanto'],
    ['longsword', 'daedric-longsword'],
    ['mace', 'daedric-mace'],
    ['spear', 'daedric-spear'],
    ['longbow', 'daedric-long-bow'],
  ];
  it.each(WEAPONS)('Bound %s attacks like %s, +1 to hit', (id, daedric) => {
    const real = attack(view(base, [worn(daedric)]), fullCatalog.get(daedric)!.name);
    const bound = attack(view(on(base, id)), BOUND[id].name);
    if (real) {
      expect(bound.hitBonus).toBe(real.hitBonus + 1);
      expect(bound.damage.dice).toEqual(real.damage.dice);
      if (id !== 'longbow') expect(bound.damageText).toBe(real.damageText);
    }
    expect(bound.weapon.silverGrade).toBe(true);
    expect(bound.bound).toMatchObject({ name: BOUND[id].name });
    expect(bound.coatable).toBe(false);
  });

  it('the longbow uses Agility for damage', () => {
    const labels = attack(view(on(base, 'longbow')), 'Bound Longbow').damage.parts.map(
      (p) => p.label,
    );
    expect(labels).toContain('Agi');
    expect(labels).not.toContain('Str');
  });

  it('the armor is the full set, +2 AC, and counts as the best type for the character', () => {
    // Agility far above Endurance: Light is best; the other way round Medium (not Heavy: same AC).
    const with_ = (agility: number, endurance: number) => {
      const c = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
      c.baseAttributes.agility.value = agility;
      c.baseAttributes.endurance.value = endurance;
      return view(on(stateOf(c), 'armor'), [], c);
    };
    const light = with_(18, 8);
    expect(light.ac.armorPoints).toBe(80);
    expect(light.ac.pieces).toHaveLength(8);
    expect(light.ac.parts.map((p) => p.label)).toContain('Light armor');
    expect(light.ac.total).toBe(10 + light.mods.agility + 8 + 2);
    expect(light.heavyArmorFatigue).toBeNull();
    const medium = with_(8, 18);
    expect(medium.ac.parts.map((p) => p.label)).toContain('Medium armor');
    // An Imperial's +1 with Medium armor counts.
    expect(medium.ac.total).toBe(10 + medium.mods.endurance + 8 + 2 + 1);
  });

  it('a racial bonus can make Heavy the best type (Nord)', () => {
    const v = view(on(base, 'armor'));
    const racial = v.ac.parts.find((p) => p.label === 'Racial');
    expect(racial?.value).toBeGreaterThan(0);
  });

  it('the shield is +3 and +1 AC, for a Mage without Block too, and allows a bash', () => {
    const s = stateOf(mage);
    const before = view(s, [], mage);
    const after = view(on(s, 'shield'), [], mage);
    expect(before.proficiencies.block).toBe(false);
    expect(after.ac.total).toBe(before.ac.total + 4);
    expect(after.block?.bash?.dice).toMatchObject({ sides: 8 });
  });
});

describe('bound equipment: what it replaces, and giving it back', () => {
  it.each(Object.keys(BOUND) as BoundId[])('ending Bound %s gives back exactly the same', (id) => {
    const before = view(base, GEAR);
    const active = on(base, id);
    const during = view(active, GEAR);
    expect(during).not.toEqual(before);
    expect(during.encumbrance.weight).toBe(before.encumbrance.weight);
    const off = done(removeEffect(active, during, active.effects[0].id));
    expect(off).toEqual(base);
    expect(view(off, GEAR)).toEqual(before);
  });

  it('armor, gloves and shoes are set aside; robes, weapons and the shield stay', () => {
    const clothes = itemsData.items
      .filter((i) => i.category === 'clothing' && !i.enchantment)
      .filter(
        (i, n, all) => all.findIndex((x) => 'slot' in x && 'slot' in i && x.slot === i.slot) === n,
      );
    const items = [...clothes.map((c) => worn(c.id)), worn('iron-longsword'), worn('iron:cuirass')];
    const aside = Object.keys(view(on(base, 'armor'), items).setAside);
    const slot = (id: string) => fullCatalog.get(id)!.clothingSlot;
    expect(
      aside
        .filter((id) => slot(id))
        .map(slot)
        .sort(),
    ).toEqual(['gloves', 'shoes']);
    expect(aside).toContain('iron:cuirass');
    expect(aside).not.toContain('iron-longsword');
  });

  it('a two-handed bound weapon sets the shield aside, a one-handed one keeps it', () => {
    const v = view(on(base, 'spear'), GEAR);
    expect(v.setAside).toEqual({ 'iron-longsword': 'Bound Spear', 'iron-shield': 'Bound Spear' });
    expect(v.ac.shield).toBeNull();
    expect(v.bound[0].replaced).toEqual(['Iron Longsword', 'Iron Shield']);
    expect(view(on(base, 'longsword'), GEAR).ac.shield?.name).toBe('Iron Shield');
  });

  it('a bound shield sets a two-handed weapon aside, and the second of two weapons', () => {
    expect(view(on(base, 'shield'), [worn('iron-battle-axe')]).setAside).toEqual({
      'iron-battle-axe': 'Bound Shield',
    });
    const two = [worn('iron-longsword'), worn('iron-dagger')];
    expect(view(on(base, 'shield'), two).setAside).toEqual({ 'iron-dagger': 'Bound Shield' });
    // A bound weapon replaces both.
    expect(Object.keys(view(on(base, 'mace'), two).setAside)).toHaveLength(2);
  });

  it('arrows stay with a bound bow', () => {
    const arrows = [...fullCatalog.values()].find((e) => e.category === 'ammunition')!;
    expect(view(on(base, 'longbow'), [worn(arrows.id)]).setAside).toEqual({});
  });

  it('Bound Armor, Shield and a one-handed weapon work together', () => {
    const v = view(on(base, 'armor', 'shield', 'longsword'), GEAR);
    expect(v.bound.map((b) => b.name)).toEqual(['Bound Armor', 'Bound Shield', 'Bound Longsword']);
    expect(v.ac.armorPoints).toBe(80);
    expect(v.ac.shield?.name).toBe('Bound Shield');
    expect(attack(v, 'Bound Longsword')).toBeDefined();
    expect(attack(v, 'Iron Longsword')).toBeUndefined();
  });

  it('the same spell again starts again: no duplicate, the same effect', () => {
    const once = on(base, 'longsword');
    const twice = addGains(
      once,
      [{ ...gain('longsword'), duration: '8 rounds' } as EffectGain],
      tools,
    );
    expect(twice).toMatchObject({ effects: [{ id: once.effects[0].id, duration: '8 rounds' }] });
  });

  it('spells that need the same place end', () => {
    const names = (s: SheetState) => s.effects.map((e) => (e.target === 'bound' ? e.bound : ''));
    expect(names(on(base, 'dagger', 'mace'))).toEqual(['mace']);
    expect(names(on(base, 'spear', 'shield'))).toEqual(['shield']);
    expect(names(on(base, 'shield', 'longbow'))).toEqual(['longbow']);
    expect(names(on(base, 'boots', 'helm', 'armor'))).toEqual(['armor']);
    expect(names(on(base, 'boots', 'gauntlets', 'cuirass', 'helm'))).toHaveLength(4);
  });

  it('other effects are left alone, and a long rest ends bound spells only', () => {
    const other: PlayEffect = { id: 'f', source: 'Potion', target: 'health', amount: 5 };
    const s = on({ ...base, effects: [other] }, 'armor');
    const rest = takeLongRest(s, view(s, GEAR));
    if ('problem' in rest) throw new Error(rest.problem);
    expect(rest.state.effects).toEqual([other]);
    expect(rest.log.text).toContain('Bound Armor ended');
  });
});

describe('bound equipment: before anything is paid', () => {
  const profs = view(stateOf(mage), [], mage).proficiencies;
  it('refuses a weapon the class has no skill for, on the spell itself', () => {
    const c = testCharacter(
      { raceId: 'imperial', birthsignId: 'the-lady' },
      {
        level: 3,
        levelHistory: historyTo(3),
        knownSpells: [{ spellId: 'bound-battle-axe', source: 'added' }],
      },
    );
    const v = view(stateOf(c), [], c);
    expect(v.spells[0].castProblem).toContain('Axe');
    expect(castSpell(stateOf(c), v, v.spells[0])).toHaveProperty('problem');
    expect(boundCheck(['battle-axe'], [], fullCatalog, profs)).toHaveProperty('problem');
    // Armor and shields are for anyone.
    expect(boundCheck(['armor', 'shield'], [], fullCatalog, profs)).toEqual({ asks: [] });
  });

  it('asks before a two-handed weapon and a bound shield replace each other', () => {
    const all = view(base).proficiencies;
    const asks = (now: BoundId, next: BoundId) =>
      boundCheck([next], on(base, now).effects, fullCatalog, all);
    expect(asks('shield', 'spear')).toEqual({ asks: ['Bound Shield'] });
    expect(asks('spear', 'shield')).toEqual({ asks: ['Bound Spear'] });
    expect(asks('shield', 'mace')).toEqual({ asks: [] });
    expect(asks('dagger', 'mace')).toEqual({ asks: [] });
    expect(asks('armor', 'boots')).toHaveProperty('problem');
  });

  it('casting pays once and logs what came and went', () => {
    const c = testWarrior({ knownSpells: [{ spellId: 'bound-dagger', source: 'added' }] });
    const start = on(stateOf(c), 'mace');
    const v = view(start, [], c);
    const s = v.spells[0];
    s.castProblem = null; // Whatever its level: only the effect matters here.
    const cast = withCastGains(
      castSpell(start, v, { ...s, cost: 1 }),
      gainsOfSpells([s.spell]),
      tools,
    );
    if ('problem' in cast) throw new Error(cast.problem);
    expect(cast.state.resources?.magicka).toBe(v.pools.magicka.max - 1);
    expect(cast.log.text).toContain('Bound Dagger, 4 rounds (Bound Mace ended)');
  });
});

describe('bound equipment: changing equipment meanwhile', () => {
  const profs = view(base).proficiencies;
  const problem = (items: Items, id: string, ...bound: BoundId[]) => {
    const added = { ...item(id), id: 'new' };
    return equipProblemWithBound(
      [...items, added],
      added,
      on(base, ...bound).effects,
      fullCatalog,
      profs,
    );
  };
  it('a place a bound item fills refuses Equip, free places work', () => {
    expect(problem([], 'iron-dagger', 'mace')).toContain('end the spell first');
    expect(problem([], 'iron-shield', 'spear')).toContain('Bound Spear');
    expect(problem([], 'iron:boots', 'armor')).toContain('Bound Armor');
    expect(problem([], 'iron-battle-axe', 'shield')).toContain('Bound Shield');
    expect(problem([worn('iron-longsword')], 'iron-dagger', 'shield')).toContain('Bound Shield');
    expect(problem([], 'iron-shield', 'mace')).toBeNull();
    expect(problem([], 'iron-dagger', 'shield')).toBeNull();
    expect(problem([], 'iron:boots', 'cuirass')).toBeNull();
  });
  it('what is set aside keeps its place, so it fits when the spell ends', () => {
    expect(problem([worn('iron-battle-axe')], 'iron-shield', 'mace')).toContain('set-aside');
  });
  it('an item unequipped meanwhile stays off when the spell ends', () => {
    const s = on(base, 'mace');
    expect(view(s, [item('iron-longsword')]).setAside).toEqual({});
  });
});

describe('bound equipment from items', () => {
  const used = [...fullCatalog.values()].filter((i) => i.enchantment?.kind === 'used');
  const summoning = used.filter((i) => i.enchantment!.bound);
  it('all 13 Demon, Fiend and Devil weapons and 8 helms have data that follows their text', () => {
    expect(summoning).toHaveLength(21);
    const texted = used.filter((i) => /\bBound\b/.test(i.enchantment!.text));
    expect(texted.map((i) => i.id).sort()).toEqual(summoning.map((i) => i.id).sort());
    for (const i of summoning) {
      const { text, bound } = i.enchantment!;
      expect(text, i.id).toContain(`${bound!.rounds} rounds`);
      if (i.category !== 'weapon') expect(text, i.id).toContain(BOUND[bound!.id].name);
      const shield =
        /^(fiend|devil)/.test(i.id) && (i.category === 'weapon' || i.id === 'fiend-helm');
      expect(!!bound!.shield, i.id).toBe(shield);
      if (shield && i.category === 'weapon') expect(i.name).toContain(bound!.shield!.resist);
    }
  });

  it('the Demon weapons hold 30 charge and cost 6', () => {
    for (const id of [
      'tanto-bound-dagger',
      'katana-bound-longsword',
      'longbow-bound-longbow',
      'mace-bound-mace',
    ]) {
      expect(fullCatalog.get(`demon-${id}`)!.enchantment).toMatchObject({
        charge: 30,
        costPerUse: 6,
      });
    }
  });

  it('a Fiend weapon gives its bound weapon, +1 AC and the resistance; again: no duplicates', () => {
    const tanto = fullCatalog.get('fiend-tanto-shock')!;
    const doc = worn(tanto.id);
    const use = (state: SheetState): SheetState => {
      const used = withItemGains(useCharge(tanto, doc, 'Nerevar'), state, gainsOfUse(tanto), tools);
      if ('problem' in used) throw new Error(used.problem);
      const { effects, addedDefenses } = used.commit;
      return { ...state, effects: effects!, addedDefenses: addedDefenses! };
    };
    const once = use(base);
    const before = view(base, [doc]);
    const v = view(once, [doc]);
    expect(v.setAside).toEqual({ [doc.id]: 'Bound Dagger' });
    expect(v.ac.total).toBe(before.ac.total + 1);
    expect(v.defenses).toContainEqual(
      expect.objectContaining({ defense: 'resistance', to: 'shock', source: tanto.name }),
    );
    const twice = use(once);
    expect(twice.effects).toHaveLength(2);
    expect(twice.addedDefenses).toHaveLength(1);
  });

  it('a helm’s single piece has the points of its text and no +2 AC', () => {
    const points = (id: BoundId) => view(on(base, id)).ac;
    expect(points('cuirass').armorPoints).toBe(24);
    expect(points('gauntlets').armorPoints).toBe(16);
    expect(points('boots').armorPoints).toBe(8);
    expect(points('helm').armorPoints).toBe(8);
    expect(points('cuirass').parts.map((p) => p.label)).not.toContain('Bound Armor');
    expect(sumParts(points('cuirass').parts)).toBe(points('cuirass').total);
  });
});
