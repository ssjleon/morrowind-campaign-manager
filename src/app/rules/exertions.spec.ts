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
    expect(exertionCost('powerAttack', 2, applied)).toEqual({
      cost: 1,
      parts: [
        { label: 'Power attack', value: 2 },
        { label: 'Conditioned', value: -1 },
      ],
    });
    expect(exertionCost('powerAttack', 1, applied).cost).toBe(1);
    expect(exertionCost('dualPowerAttack', 3, applied).cost).toBe(2);
    expect(exertionCost('block', 1, applied)).toEqual({
      cost: 0,
      parts: [
        { label: 'Block', value: 1 },
        { label: 'Conditioned', value: -1 },
      ],
    });
    expect(exertionCost('sprint', 2, applied).cost).toBe(2);
  });

  it('is unavailable while Weary or Collapsed, and never overspends', () => {
    expect(exertionProblem('sprint', 2, 5, 'Steady')).toBeNull();
    expect(exertionProblem('sprint', 2, 2, 'Weary')).toBe(
      'Weary: power attacks, sprints, leaps, shield bashes and blocks are unavailable',
    );
    expect(exertionProblem('powerAttack', 3, 2, 'Winded')).toBe(
      'Not enough fatigue for power attack (needs 3, you have 2)',
    );
    expect(exertionProblem('block', 0, 0, 'Collapsed')).not.toBeNull();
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
