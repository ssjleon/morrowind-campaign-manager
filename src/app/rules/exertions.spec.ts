import { ActiveFeature, appliedModifiers } from './features';
import {
  canDualWield,
  exertionCost,
  exertionProblem,
  powerAttackCost,
  shieldBashDice,
} from './exertions';
import { FeatureEffect } from '../models';

function feature(id: string, name: string, effect: FeatureEffect): ActiveFeature {
  return {
    key: `feature:${id}`,
    id,
    name,
    text: '',
    source: 'Warrior',
    origin: 'class',
    level: 7,
    effect,
  };
}

/** Warrior 7, Conditioned (Classes): power attacks -1, Block 0. */
const conditioned = feature('conditioned', 'Conditioned', {
  kind: 'passive',
  modifiers: [
    { type: 'exertionCost', exertion: 'powerAttack', minus: 1 },
    { type: 'exertionCost', exertion: 'dualPowerAttack', minus: 1 },
    { type: 'exertionCost', exertion: 'block', value: 0 },
    { type: 'noHeavyArmorFatigue' },
  ],
});

describe('exertions', () => {
  it('power attack cost by weapon: short blades 1, two-handed 3, others 2', () => {
    expect(powerAttackCost({ skill: 'Short Blade', hands: 1 })).toBe(1);
    expect(powerAttackCost({ skill: 'Long Blade', hands: 2 })).toBe(3);
    expect(powerAttackCost({ skill: 'Long Blade', hands: 1 })).toBe(2);
    expect(powerAttackCost({ skill: 'Blunt Weapon', hands: 1 })).toBe(2);
  });

  it('Conditioned: power attacks -1 (never below 1), Block costs 0', () => {
    const applied = appliedModifiers([conditioned], {}, null);
    expect(exertionCost('powerAttack', 2, applied, 'Light')).toEqual({
      cost: 1,
      parts: [
        { label: 'Power attack', value: 2 },
        { label: 'Conditioned', value: -1 },
      ],
    });
    expect(exertionCost('powerAttack', 1, applied, 'Light').cost).toBe(1);
    expect(exertionCost('dualPowerAttack', 3, applied, 'Light').cost).toBe(2);
    expect(exertionCost('block', 1, applied, 'Light')).toEqual({
      cost: 0,
      parts: [
        { label: 'Block', value: 1 },
        { label: 'Conditioned', value: -1 },
      ],
    });
    expect(exertionCost('sprint', 2, applied, 'Light').cost).toBe(2);
  });

  it('is unavailable while Weary or Collapsed, and never overspends', () => {
    expect(exertionProblem('sprint', 2, 5, 'Steady', 'Light')).toBeNull();
    expect(exertionProblem('sprint', 2, 2, 'Weary', 'Light')).toBe(
      'Weary: power attacks, sprints, leaps, shield bashes and blocks are unavailable',
    );
    expect(exertionProblem('powerAttack', 3, 2, 'Winded', 'Light')).toBe(
      'Not enough fatigue for power attack (needs 3, you have 2)',
    );
    expect(exertionProblem('block', 0, 0, 'Collapsed', 'Light')).not.toBeNull();
  });

  const ALL = ['powerAttack', 'dualPowerAttack', 'shieldBash', 'block', 'sprint', 'leap'] as const;

  it('Burdened: a sprint costs 3 instead of 2, nothing else changes', () => {
    expect(exertionCost('sprint', 2, [], 'Burdened')).toEqual({
      cost: 3,
      parts: [
        { label: 'Sprint', value: 2 },
        { label: 'Burdened', value: 1 },
      ],
    });
    for (const id of ALL.filter((e) => e !== 'sprint')) {
      expect(exertionCost(id, 2, [], 'Burdened').cost, id).toBe(2);
    }
    for (const id of ALL) expect(exertionProblem(id, 2, 9, 'Fresh', 'Burdened'), id).toBeNull();
    // Two fatigue pay for a sprint only without the load.
    expect(exertionProblem('sprint', 3, 2, 'Steady', 'Burdened')).toContain('needs 3');
  });

  it('Heavy: no sprinting or leaping; Overloaded: no exertions; Weary is said first', () => {
    const refused = (tier: 'Light' | 'Heavy' | 'Overloaded') =>
      ALL.filter((id) => exertionProblem(id, 1, 9, 'Fresh', tier));
    expect(refused('Light')).toEqual([]);
    expect(refused('Heavy')).toEqual(['sprint', 'leap']);
    expect(refused('Overloaded')).toEqual([...ALL]);
    expect(exertionProblem('sprint', 2, 9, 'Weary', 'Overloaded')).toMatch(/^Weary/);
  });

  it('features that set or lower a cost work on top of the load', () => {
    const set = feature('hit-and-run', 'Hit and Run', {
      kind: 'passive',
      modifiers: [{ type: 'exertionCost', exertion: 'sprint', value: 1 }],
    });
    const applied = appliedModifiers([set], {}, null);
    expect(exertionCost('sprint', 2, applied, 'Burdened')).toEqual({
      cost: 1,
      parts: [
        { label: 'Sprint', value: 2 },
        { label: 'Burdened', value: 1 },
        { label: 'Hit and Run', value: -2 },
      ],
    });
  });

  it('shield bash dice by shield type', () => {
    expect(['Light', 'Medium', 'Heavy'].map((t) => shieldBashDice(t as 'Light'))).toEqual([
      '1d4',
      '1d6',
      '1d8',
    ]);
  });

  it('dual wielding needs two Light one-handed weapons, unless a feature allows any', () => {
    const dagger = { hands: 1 as const, properties: ['Light'] };
    const sword = { hands: 1 as const, properties: [] };
    const claymore = { hands: 2 as const, properties: [] };
    expect(canDualWield([dagger, dagger], false)).toBe(true);
    expect(canDualWield([dagger, sword], false)).toBe(false);
    expect(canDualWield([dagger, sword], true)).toBe(true);
    expect(canDualWield([dagger, claymore], true)).toBe(false);
    expect(canDualWield([dagger], true)).toBe(false);
  });
});
