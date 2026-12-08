import {
  attributeSetScore,
  rollAttributePool,
  rollAttributeSet,
  rollDie,
  rollWarwyrd,
  warwyrdValue,
} from './dice';

/** A random source that returns the given values in turn. */
function sequence(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

/** The random value that makes a d`sides` roll `face`. */
const face = (value: number, sides: number) => (value - 1) / sides;

describe('rollDie', () => {
  it('covers 1 to sides', () => {
    expect(rollDie(6, () => 0)).toBe(1);
    expect(rollDie(6, () => 0.9999)).toBe(6);
    expect(rollDie(4, () => 0.5)).toBe(3);
  });
});

describe('rollAttributeSet (4d6 drop the lowest)', () => {
  it('drops the lowest die', () => {
    const set = rollAttributeSet(sequence(face(5, 6), face(2, 6), face(6, 6), face(4, 6)));
    expect(set).toEqual({ dice: [5, 2, 6, 4], dropped: 1 });
    expect(attributeSetScore(set)).toBe(15);
  });

  it('drops only one die when several tie for lowest', () => {
    const set = rollAttributeSet(sequence(face(3, 6)));
    expect(set).toEqual({ dice: [3, 3, 3, 3], dropped: 0 });
    expect(attributeSetScore(set)).toBe(9);
  });

  it('always scores 3-18', () => {
    expect(attributeSetScore(rollAttributeSet(() => 0))).toBe(3);
    expect(attributeSetScore(rollAttributeSet(() => 0.9999))).toBe(18);
  });
});

describe('rollAttributePool', () => {
  it('rolls eight sets', () => {
    expect(rollAttributePool(Math.random)).toHaveLength(8);
  });
});

describe('Warwyrd (3d4 keep the highest)', () => {
  it('rolls three d4 and keeps the highest', () => {
    const dice = rollWarwyrd(sequence(face(1, 4), face(3, 4), face(2, 4)));
    expect(dice).toEqual([1, 3, 2]);
    expect(warwyrdValue(dice)).toBe(3);
  });
});
