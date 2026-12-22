import { FortifyEffect, PlayEffect } from '../models';
import { maxMagicka } from './magicka';
import {
  addFortify,
  clampPools,
  damageAttributeScore,
  damageResource,
  effectiveAttribute,
  fortifiedMax,
  fortifyBonus,
  Pools,
  removeFortify,
  restoreAttributeScore,
  restoreResource,
} from './resources';

const effect = (id: string, target: FortifyEffect['target'], amount: number): FortifyEffect => ({
  id,
  source: 'Potion',
  target,
  amount,
});

describe('damageResource / restoreResource', () => {
  it('never goes below 0', () => {
    expect(damageResource(5, 3)).toBe(2);
    expect(damageResource(5, 8)).toBe(0);
  });

  it('never restores above the maximum', () => {
    expect(restoreResource(5, 3, 12)).toBe(8);
    expect(restoreResource(10, 5, 12)).toBe(12);
  });

  it('restores up to the fortified maximum', () => {
    const max = fortifiedMax(12, [effect('a', 'health', 20)], 'health');
    expect(restoreResource(12, 30, max)).toBe(32);
  });
});

describe('fortify', () => {
  const base: Pools = { health: 12, magicka: 60, fatigue: 10 };
  const maxAfter = (effects: PlayEffect[]): Pools => ({
    health: fortifiedMax(base.health, effects, 'health'),
    magicka: fortifiedMax(base.magicka, effects, 'magicka'),
    fatigue: fortifiedMax(base.fatigue, effects, 'fatigue'),
  });

  it('raises the maximum and the current value (Redguard Adrenaline Rush: +20 Health)', () => {
    const rush = effect('rush', 'health', 20);
    const after = addFortify([], { health: 7, magicka: 60, fatigue: 10 }, rush);
    expect(after.effects).toEqual([rush]);
    expect(after.current.health).toBe(27);
    expect(maxAfter(after.effects).health).toBe(32);
  });

  it('lowers the maximum on removal and clamps the current value', () => {
    const rush = effect('rush', 'health', 20);
    const added = addFortify([], { health: 12, magicka: 60, fatigue: 10 }, rush);
    expect(added.current.health).toBe(32);
    const removed = removeFortify(added.effects, added.current, 'rush', maxAfter);
    expect(removed.effects).toEqual([]);
    expect(removed.current.health).toBe(12);
  });

  it('keeps a current value that is already under the lower maximum', () => {
    const rush = effect('rush', 'health', 20);
    const removed = removeFortify(
      [rush],
      { health: 5, magicka: 60, fatigue: 10 },
      'rush',
      maxAfter,
    );
    expect(removed.current.health).toBe(5);
  });

  it('adds Fortify Magicka after the percentages (High Elf + Mage: 20 → 60, then +10)', () => {
    const highElfMage = [
      { type: 'magickaPercent' as const, value: 150 },
      { type: 'magickaPercent' as const, value: 50 },
    ];
    const max = fortifiedMax(maxMagicka(20, highElfMage), [effect('p', 'magicka', 10)], 'magicka');
    expect(max).toBe(70);
  });

  it('leaves the pools alone for attribute effects', () => {
    const current = { health: 7, magicka: 3, fatigue: 2 };
    expect(addFortify([], current, effect('s', 'strength', 5)).current).toBe(current);
  });

  it('sums the effects per target', () => {
    const effects = [
      effect('a', 'strength', 2),
      effect('b', 'strength', 3),
      effect('c', 'agility', 1),
    ];
    expect(fortifyBonus(effects, 'strength')).toBe(5);
    expect(fortifyBonus(effects, 'health')).toBe(0);
  });
});

describe('clampPools', () => {
  it('brings each pool down to its maximum', () => {
    expect(
      clampPools({ health: 20, magicka: 5, fatigue: 9 }, { health: 15, magicka: 10, fatigue: 8 }),
    ).toEqual({
      health: 15,
      magicka: 5,
      fatigue: 8,
    });
  });
});

describe('attributes', () => {
  it('is the final score − damage + fortify, between 0 and 30', () => {
    expect(effectiveAttribute(14, 3, 0)).toBe(11);
    expect(effectiveAttribute(14, 0, 5)).toBe(19);
    expect(effectiveAttribute(28, 0, 5)).toBe(30);
    expect(effectiveAttribute(3, 3, 0)).toBe(0);
  });

  it('never damages the score below 0', () => {
    expect(damageAttributeScore(0, 4, 14)).toBe(4);
    expect(damageAttributeScore(12, 4, 14)).toBe(14);
  });

  it('never restores above the character’s own normal score', () => {
    expect(restoreAttributeScore(4, 1)).toBe(3);
    expect(restoreAttributeScore(2, 5)).toBe(0);
  });
});
