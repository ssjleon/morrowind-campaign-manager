import classesJson from '../../../public/data/classes.json';
import { ClassesData, FeatureEffect, Spell } from '../models';
import {
  ActiveFeature,
  appliedModifiers,
  byLevel,
  damageTaken,
  Defense,
  featureUses,
  FeatureConditions,
  spellCostParts,
  usesCountValue,
} from './features';
import { sumParts } from './roll-parts';

const classes = (classesJson as unknown as ClassesData).classes;

/** A class or specialty feature from classes.json, as the sheet has it. */
function feature(id: string): ActiveFeature {
  for (const cls of classes) {
    const all = [
      ...cls.features.map((f) => ({ f, owner: cls.name })),
      ...cls.subclasses.flatMap((s) => s.features.map((f) => ({ f, owner: s.name }))),
    ];
    const found = all.find((x) => x.f.id === id);
    if (found) {
      return {
        key: `feature:${id}`,
        id,
        name: found.f.name,
        text: found.f.text ?? '',
        source: found.owner,
        origin: 'class',
        level: found.f.level ?? 1,
        effect: found.f.effect,
      };
    }
  }
  throw new Error(`No feature ${id}`);
}

function made(id: string, name: string, effect: FeatureEffect): ActiveFeature {
  return {
    key: `feature:${id}`,
    id,
    name,
    text: '',
    source: 'Test',
    origin: 'class',
    level: 1,
    effect,
  };
}

const spell = (level: string, magicka: number, school = 'Destruction', id = 'test'): Spell =>
  ({ id, school, level, group: 'Test', magicka }) as unknown as Spell;

const cost = (s: Spell, ids: string[]) =>
  sumParts(spellCostParts(s, appliedModifiers(ids.map(feature), {}, null)));

describe('spellCostParts', () => {
  it('Efficient Casting: Novice spells cost 1 less, never below 1 (5 -> 4, 2 -> 1, 1 -> 1)', () => {
    expect(cost(spell('Novice', 5), ['efficient-casting'])).toBe(4);
    expect(cost(spell('Novice', 2), ['efficient-casting'])).toBe(1);
    expect(cost(spell('Novice', 1), ['efficient-casting'])).toBe(1);
    expect(cost(spell('Apprentice', 18), ['efficient-casting'])).toBe(18);
  });

  it('labels the reduction with the feature name', () => {
    const parts = spellCostParts(
      spell('Novice', 5),
      appliedModifiers([feature('efficient-casting')], {}, null),
    );
    expect(parts).toEqual([
      { label: 'Magicka', value: 5 },
      { label: 'Efficient Casting', value: -1 },
    ]);
  });

  it('Efficient Casting (2): Apprentice spells -2 (18 -> 16), min 1', () => {
    const both = ['efficient-casting', 'efficient-casting-2'];
    expect(cost(spell('Apprentice', 18), both)).toBe(16);
    expect(cost(spell('Apprentice', 2), both)).toBe(1);
  });

  it('Arcane Resilience: Journeyman spells -4, min 1', () => {
    expect(cost(spell('Journeyman', 30), ['arcane-resilience'])).toBe(26);
    expect(cost(spell('Journeyman', 3), ['arcane-resilience'])).toBe(1);
  });

  it('Archmage: Expert and Master spells x0.9, rounded down (36 -> 32)', () => {
    expect(cost(spell('Expert', 36), ['archmage'])).toBe(32);
    expect(cost(spell('Master', 50), ['archmage'])).toBe(45);
  });

  it('Efficient Casting and Mender stack on a Novice Restoration spell (5 -> 2), min 1', () => {
    const both = ['efficient-casting', 'mender'];
    expect(cost(spell('Novice', 5, 'Restoration'), both)).toBe(2);
    expect(cost(spell('Novice', 3, 'Restoration'), both)).toBe(1);
    expect(cost(spell('Novice', 5, 'Destruction'), both)).toBe(4);
  });

  it('halves first (rounded up), then flat reductions', () => {
    // Weightless: Feather 15 -> 8; Efficient Casting would not apply (Apprentice), so a
    // made-up Novice one shows the order: 15 -> 8 -> 7.
    const half = made('half', 'Half', {
      kind: 'passive',
      modifiers: [{ type: 'spellCost', spells: { ids: ['feather'] }, half: true }],
    });
    const applied = appliedModifiers([half, feature('efficient-casting')], {}, null);
    const parts = spellCostParts(spell('Novice', 15, 'Alteration', 'feather'), applied);
    expect(parts).toEqual([
      { label: 'Magicka', value: 15 },
      { label: 'Half (half)', value: -7 },
      { label: 'Efficient Casting', value: -1 },
    ]);
  });

  it('a free cast costs 0, beating the minimum of 1', () => {
    const free = made('free', 'Night Eye', {
      kind: 'passive',
      modifiers: [{ type: 'spellCost', spells: { ids: ['night-eye'] }, free: true }],
    });
    const applied = appliedModifiers([free, feature('efficient-casting')], {}, null);
    expect(sumParts(spellCostParts(spell('Novice', 5, 'Illusion', 'night-eye'), applied))).toBe(0);
  });
});

describe('uses', () => {
  const ctx = {
    level: 10,
    proficiencyBonus: 4,
    mods: {
      strength: 0,
      intelligence: 3,
      willpower: -1,
      agility: 0,
      speed: 0,
      endurance: 0,
      personality: 2,
      luck: 0,
    },
  };

  it('counts a number, Prof, an attribute mod (min) and by level', () => {
    expect(usesCountValue(2, ctx)).toBe(2);
    expect(usesCountValue('prof', ctx)).toBe(4);
    expect(usesCountValue({ attribute: 'willpower', min: 1 }, ctx)).toBe(1);
    expect(usesCountValue({ attribute: 'personality', min: 1 }, ctx)).toBe(2);
    expect(usesCountValue({ byLevel: { '1': 2, '5': 3, '10': 4, '18': 5 } }, ctx)).toBe(4);
    expect(byLevel({ byLevel: { '1': '1d6', '5': '1d8' } }, 4)).toBe('1d6');
  });

  it('Archmage raises Spell Weaving to 2 uses per short rest', () => {
    const weaving = feature('spell-weaving');
    expect(featureUses(weaving, [], ctx)).toEqual({ max: 1, reset: 'short' });
    const applied = appliedModifiers([weaving, feature('archmage')], {}, null);
    expect(featureUses(weaving, applied, ctx)).toEqual({ max: 2, reset: 'short' });
  });

  it('Meditation: once per long rest, used during a short rest', () => {
    const meditation = feature('meditation');
    expect(featureUses(meditation, [], ctx)).toEqual({ max: 1, reset: 'long' });
    expect(meditation.effect.action).toBe('shortRest');
  });
});

describe('appliedModifiers', () => {
  const conditions: FeatureConditions = {
    wearingArmor: true,
    heavyArmor: false,
    notHeavyLoad: true,
    shield: false,
    dualWielding: false,
    emptyOffHand: true,
    bladeDiscipline: false,
    conscious: true,
  };

  it('applies a toggle only while it is on', () => {
    const fury = feature('battle-fury');
    expect(appliedModifiers([fury], {}, conditions)).toEqual([]);
    const on = appliedModifiers([fury], { 'feature:battle-fury': '' }, conditions);
    expect(on.map((a) => a.modifier.type)).toContain('noCasting');
  });

  it('checks `when` against the equipment, and skips it in the early pass', () => {
    const training = made('armor-training', 'Armor Training', {
      kind: 'passive',
      modifiers: [{ type: 'ac', value: 1, when: ['wearingArmor'] }],
    });
    expect(appliedModifiers([training], {}, conditions)).toHaveLength(1);
    expect(appliedModifiers([training], {}, { ...conditions, wearingArmor: false })).toEqual([]);
    expect(appliedModifiers([training], {}, null)).toEqual([]);
  });
});

describe('damageTaken', () => {
  const fire = (defense: Defense['defense'], source = 'Dark Elf'): Defense => ({
    defense,
    to: 'fire',
    source,
  });

  it('applies nothing without a damage type', () => {
    expect(damageTaken(10, null, [fire('immunity')]).amount).toBe(10);
  });

  it('immunity 0, resistance half rounded down, weakness x2', () => {
    expect(damageTaken(9, 'fire', [fire('immunity')]).amount).toBe(0);
    expect(damageTaken(9, 'fire', [fire('resistance')]).amount).toBe(4);
    expect(damageTaken(9, 'fire', [fire('weakness')]).amount).toBe(18);
    expect(damageTaken(9, 'frost', [fire('resistance')]).amount).toBe(9);
  });

  it('two weaknesses are a critical weakness (x3); weakness and resistance cancel', () => {
    expect(damageTaken(5, 'fire', [fire('weakness', 'A'), fire('weakness', 'B')]).amount).toBe(15);
    expect(damageTaken(5, 'fire', [fire('criticalWeakness')]).amount).toBe(15);
    expect(damageTaken(5, 'fire', [fire('weakness'), fire('resistance')]).amount).toBe(5);
  });

  it('explains each step', () => {
    expect(damageTaken(9, 'fire', [fire('resistance')]).parts).toEqual([
      'Resistance to fire (Dark Elf): half, rounded down',
    ]);
  });

  it('Trollkin adds half the level to fire damage and nullifies a fire resistance', () => {
    const trollkin = { value: 3, label: 'Trollkin' };
    expect(damageTaken(8, 'fire', [], trollkin).amount).toBe(11);
    expect(damageTaken(8, 'fire', [fire('resistance')], trollkin).amount).toBe(8);
  });
});
