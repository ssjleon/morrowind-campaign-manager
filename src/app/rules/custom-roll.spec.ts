import { customRoll, customRollProblem } from './custom-roll';

/** A random source that makes dice with `sides` faces show these numbers. */
const showing = (sides: number, ...faces: number[]) => {
  const queue = [...faces];
  return () => (queue.shift()! - 0.5) / sides;
};

describe('custom rolls', () => {
  it('shows each die, the modifier and the total', () => {
    const roll = customRoll({ count: 2, sides: 6, modifier: 1 }, showing(6, 4, 3));
    expect(roll).toMatchObject({ dice: [4, 3], total: 8, formula: '2d6 + 1' });
    expect(roll.text).toBe('2d6 + 1 → 4, 3 + 1 = 8');
  });

  it('writes a minus, several dice without a modifier, and a lone die', () => {
    expect(customRoll({ count: 1, sides: 4, modifier: -2 }, showing(4, 1)).text).toBe(
      '1d4 - 2 → 1 - 2 = -1',
    );
    expect(customRoll({ count: 2, sides: 8, modifier: 0 }, showing(8, 5, 6)).text).toBe(
      '2d8 → 5, 6 = 11',
    );
    expect(customRoll({ count: 1, sides: 100, modifier: 0 }, showing(100, 100)).text).toBe(
      '1d100 → 100',
    );
  });

  it('takes 1-20 dice and a whole modifier', () => {
    const problem = (count: number, modifier = 0) =>
      customRollProblem({ count, sides: 6, modifier });
    expect(problem(1)).toBeNull();
    expect(problem(20, -999)).toBeNull();
    for (const count of [0, 21, 1.5, NaN]) expect(problem(count)).toBe('Roll 1 to 20 dice');
    for (const modifier of [1.5, NaN, 1000]) expect(problem(1, modifier)).toContain('modifier');
  });
});
