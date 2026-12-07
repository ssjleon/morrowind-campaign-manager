import { HitDie } from '../models';
import { averageRoll, dieMax, isValidRoll, isValidStoredRoll, rollRange } from './rolls';

describe('dieMax', () => {
  it.each<[HitDie, number]>([
    ['d8', 8],
    ['d10', 10],
    ['d12', 12],
  ])('%s has a maximum of %i', (die, max) => {
    expect(dieMax(die)).toBe(max);
  });
});

describe('rollRange', () => {
  it.each<[HitDie, number]>([
    ['d8', 8],
    ['d10', 10],
    ['d12', 12],
  ])('health with a %s is 1 to %i', (die, max) => {
    expect(rollRange('health', die)).toEqual({ min: 1, max });
  });

  it('Warwyrd (3d4 keep highest) is 1 to 4', () => {
    expect(rollRange('warwyrd')).toEqual({ min: 1, max: 4 });
  });

  it('an attribute score (4d6 drop lowest) is 3 to 18', () => {
    expect(rollRange('attribute')).toEqual({ min: 3, max: 18 });
  });
});

describe('averageRoll', () => {
  it.each<[HitDie, number]>([
    ['d12', 7],
    ['d10', 6],
    ['d8', 5],
  ])('health with a %s averages %i (die / 2 + 1)', (die, average) => {
    expect(averageRoll('health', die)).toBe(average);
  });

  it('Warwyrd averages 3', () => {
    expect(averageRoll('warwyrd')).toBe(3);
  });
});

describe('isValidRoll', () => {
  describe.each<[HitDie, number]>([
    ['d8', 8],
    ['d10', 10],
    ['d12', 12],
  ])('health with a %s', (die, max) => {
    it('accepts 1 and the die maximum', () => {
      expect(isValidRoll('health', 1, die)).toBe(true);
      expect(isValidRoll('health', max, die)).toBe(true);
    });

    it('rejects 0 and maximum + 1', () => {
      expect(isValidRoll('health', 0, die)).toBe(false);
      expect(isValidRoll('health', max + 1, die)).toBe(false);
    });
  });

  it('Warwyrd accepts 1 to 4 and rejects 0 and 5', () => {
    expect(isValidRoll('warwyrd', 1)).toBe(true);
    expect(isValidRoll('warwyrd', 4)).toBe(true);
    expect(isValidRoll('warwyrd', 0)).toBe(false);
    expect(isValidRoll('warwyrd', 5)).toBe(false);
  });

  it('attributes accept 3 to 18 and reject 2, 0 and 19', () => {
    expect(isValidRoll('attribute', 3)).toBe(true);
    expect(isValidRoll('attribute', 18)).toBe(true);
    expect(isValidRoll('attribute', 2)).toBe(false);
    expect(isValidRoll('attribute', 0)).toBe(false);
    expect(isValidRoll('attribute', 19)).toBe(false);
  });

  it.each([2.5, 3.5, NaN, Infinity, -1])('rejects %s', (value) => {
    expect(isValidRoll('health', value, 'd8')).toBe(false);
    expect(isValidRoll('warwyrd', value)).toBe(false);
    expect(isValidRoll('attribute', value)).toBe(false);
  });
});

describe('isValidStoredRoll', () => {
  it('accepts the average for health and Warwyrd', () => {
    expect(isValidStoredRoll('health', { method: 'average', value: 7 }, 'd12')).toBe(true);
    expect(isValidStoredRoll('warwyrd', { method: 'average', value: 3 })).toBe(true);
  });

  it('rejects an "average" that is not the average', () => {
    expect(isValidStoredRoll('health', { method: 'average', value: 8 }, 'd12')).toBe(false);
    expect(isValidStoredRoll('warwyrd', { method: 'average', value: 4 })).toBe(false);
  });

  it('never accepts an average for attributes', () => {
    expect(isValidStoredRoll('attribute', { method: 'average', value: 10 })).toBe(false);
  });

  it('checks the range for rolled and manual values', () => {
    expect(isValidStoredRoll('health', { method: 'rolled', value: 10 }, 'd10')).toBe(true);
    expect(isValidStoredRoll('health', { method: 'manual', value: 11 }, 'd10')).toBe(false);
    expect(isValidStoredRoll('attribute', { method: 'manual', value: 18 })).toBe(true);
    expect(isValidStoredRoll('attribute', { method: 'rolled', value: 2.5 })).toBe(false);
  });

  it('rejects an unknown method', () => {
    const bad = { method: 'guessed', value: 3 } as unknown as { method: 'manual'; value: number };
    expect(isValidStoredRoll('warwyrd', bad)).toBe(false);
  });
});
