import { formatDamage, formatDice, parseDice, rollDamage } from './dice-expression';
import { dice } from './testing';

describe('parseDice / formatDice', () => {
  it('reads plain dice, and dice with a modifier', () => {
    expect(parseDice('1d12')).toEqual({ count: 1, sides: 12, modifier: 0 });
    expect(parseDice('2d6+1')).toEqual({ count: 2, sides: 6, modifier: 1 });
    expect(parseDice('1d4-1')).toEqual({ count: 1, sides: 4, modifier: -1 });
    expect(parseDice(' 10d6 ')).toEqual({ count: 10, sides: 6, modifier: 0 });
  });

  it('refuses anything else', () => {
    expect(() => parseDice('d20')).toThrow();
    expect(() => parseDice('1 damage')).toThrow();
  });

  it('formats with spaces around the sign', () => {
    expect(formatDice(parseDice('1d8'))).toBe('1d8');
    expect(formatDice({ count: 1, sides: 8, modifier: 3 })).toBe('1d8 + 3');
    expect(formatDice({ count: 1, sides: 4, modifier: -1 })).toBe('1d4 - 1');
  });

  it('shows a damage formula as dice + all modifiers added up', () => {
    // Armory: a Daedric Longsword is 1d8 + 4 plus the attribute mod (Str 3 here).
    const formula = {
      dice: parseDice('1d8'),
      parts: [
        { label: 'Material', value: 4 },
        { label: 'Str', value: 3 },
      ],
    };
    expect(formatDamage(formula)).toBe('1d8 + 7');
  });
});

describe('rollDamage', () => {
  const longsword = {
    dice: parseDice('1d8'),
    parts: [
      { label: 'Material', value: 4 },
      { label: 'Str', value: 3 },
    ],
  };

  it('Two-Handed: rerolls dice of 1 or 2 once and keeps the new roll', () => {
    const claymore = {
      dice: parseDice('2d6'),
      parts: [],
      rerollLow: { max: 2, label: 'Fighting Style: Two-Handed' },
    };
    // d6 rolls: 1 (rerolled -> 1, kept), 5.
    const roll = rollDamage(claymore, dice([1, 6], [5, 6], [1, 6]));
    expect(roll.dice).toEqual([1, 5]);
    expect(roll.detail).toBe('2d6 (1, 5) = 6 (Fighting Style: Two-Handed: rerolled 1→1)');
  });

  it('adds the labelled modifiers to the dice', () => {
    const roll = rollDamage(longsword, dice([5, 8]));
    expect(roll.total).toBe(12);
    expect(roll.detail).toBe('1d8 (5) + Material 4 + Str 3 = 12');
  });

  it('doubles the dice, not the modifiers, on a critical hit', () => {
    const roll = rollDamage(longsword, dice([5, 8], [2, 8]), true);
    expect(roll.dice).toEqual([5, 2]);
    expect(roll.total).toBe(5 + 2 + 4 + 3);
    expect(roll.detail).toBe('Critical: 2d8 (5, 2) + Material 4 + Str 3 = 14');
  });

  it('doubles every die of a multi-die spell: 4d8 becomes 8d8', () => {
    const roll = rollDamage({ dice: parseDice('4d8'), parts: [] }, dice([1, 8]), true);
    expect(roll.dice).toHaveLength(8);
    expect(roll.total).toBe(8);
  });

  it('keeps a minimum ("1d4-1 points (minimum 1)")', () => {
    const roll = rollDamage({ dice: parseDice('1d4-1'), parts: [], minimum: 1 }, dice([1, 4]));
    expect(roll.total).toBe(1);
    expect(roll.detail).toBe('1d4 (1) + Mod -1 = 1 (minimum 1)');
  });
});
