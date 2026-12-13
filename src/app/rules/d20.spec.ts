import { rollD20 } from './d20';
import { formatBonus } from './roll-parts';
import { vi } from 'vitest';
import { dice } from './testing';

const parts = [
  { label: 'Str', value: 3 },
  { label: 'Prof', value: 2 },
  { label: 'Fatigue', value: -1 },
];

describe('rollD20', () => {
  it('labels every part of the breakdown', () => {
    const roll = rollD20(parts, dice([14, 20]));
    expect(roll.total).toBe(18);
    expect(roll.detail).toBe('d20 (14) + Str 3 + Prof 2 + Fatigue -1 = 18');
    expect(roll.critical).toBe(false);
    expect(roll.autoMiss).toBe(false);
  });

  it('marks a natural 20 on a hit roll as a critical hit', () => {
    expect(rollD20(parts, dice([20, 20]), { hit: true }).critical).toBe(true);
    expect(rollD20(parts, dice([19, 20]), { hit: true }).critical).toBe(false);
  });

  it('crits on 19 too for Keen weapons', () => {
    expect(rollD20(parts, dice([19, 20]), { hit: true, critMin: 19 }).critical).toBe(true);
  });

  it('marks a natural 1 on a hit roll as an automatic miss, whatever the total', () => {
    const roll = rollD20([{ label: 'Str', value: 30 }], dice([1, 20]), { hit: true });
    expect(roll.autoMiss).toBe(true);
    expect(roll.critical).toBe(false);
  });

  it('has no criticals or automatic misses on checks and saves', () => {
    expect(rollD20(parts, dice([20, 20])).critical).toBe(false);
    expect(rollD20(parts, dice([1, 20])).autoMiss).toBe(false);
  });

  it('shows a lone d20 when there is nothing to add', () => {
    expect(rollD20([], dice([7, 20])).detail).toBe('d20 (7) = 7');
  });
});

describe('rollD20 with advantage and disadvantage', () => {
  it('keeps the higher die with advantage and shows both', () => {
    const roll = rollD20([{ label: 'Str', value: 5 }], dice([17, 20], [6, 20]), {
      mode: 'advantage',
    });
    expect(roll.total).toBe(22);
    expect(roll.dice).toEqual([
      { value: 17, dropped: false },
      { value: 6, dropped: true },
    ]);
    expect(roll.short).toBe('17 / 6 → 17 + 5 = 22');
    expect(roll.detail).toBe('d20 (17 / 6 → 17, advantage) + Str 5 = 22');
  });

  it('keeps the lower die with disadvantage', () => {
    const roll = rollD20([{ label: 'Str', value: -1 }], dice([17, 20], [6, 20]), {
      mode: 'disadvantage',
    });
    expect(roll.total).toBe(5);
    expect(roll.dice.map((d) => d.dropped)).toEqual([true, false]);
    expect(roll.short).toBe('17 / 6 → 6 - 1 = 5');
  });

  it('drops one die when both show the same', () => {
    const roll = rollD20([], dice([9, 20], [9, 20]), { mode: 'advantage' });
    expect(roll.dice.filter((d) => d.dropped)).toHaveLength(1);
  });

  it('rolls exactly one d20 normally and two otherwise', () => {
    const random = vi.fn(dice([9, 20]));
    rollD20([], random);
    expect(random).toHaveBeenCalledTimes(1);
    rollD20([], random, { mode: 'disadvantage' });
    expect(random).toHaveBeenCalledTimes(3);
  });

  it('decides criticals (Keen too) and natural 1s on the kept die only', () => {
    const roll = (a: number, b: number, mode: 'advantage' | 'disadvantage', critMin = 20) =>
      rollD20(parts, dice([a, 20], [b, 20]), { hit: true, critMin, mode });
    expect(roll(20, 1, 'advantage')).toMatchObject({ critical: true, autoMiss: false });
    expect(roll(20, 1, 'disadvantage')).toMatchObject({ critical: false, autoMiss: true });
    expect(roll(1, 1, 'advantage').autoMiss).toBe(true);
    expect(roll(3, 19, 'advantage', 19).critical).toBe(true);
    expect(roll(3, 19, 'disadvantage', 19).critical).toBe(false);
  });

  it('applies a floor to the kept die', () => {
    const roll = rollD20([{ label: 'Agi', value: 3 }], dice([4, 20], [2, 20]), {
      mode: 'advantage',
      floor: { value: 10, label: 'Master Thief' },
    });
    expect(roll.total).toBe(13);
    expect(roll.detail).toBe('d20 (4 / 2 → 4 → 10, Master Thief, advantage) + Agi 3 = 13');
    const high = rollD20([], dice([4, 20], [15, 20]), {
      mode: 'advantage',
      floor: { value: 10, label: 'Master Thief' },
    });
    expect(high.total).toBe(15);
  });

  it("uses the player's own dice instead of rolling, and says so", () => {
    const random = vi.fn(dice([9, 20]));
    const roll = rollD20([], random, { mode: 'advantage', dice: [3, 12] });
    expect(roll.total).toBe(12);
    expect(roll.detail).toBe('d20 (3 / 12 → 12, advantage, own dice) = 12');
    expect(random).not.toHaveBeenCalled();
  });
});

describe('formatBonus', () => {
  it('always shows the sign', () => {
    expect(formatBonus(5)).toBe('+5');
    expect(formatBonus(0)).toBe('+0');
    expect(formatBonus(-1)).toBe('-1');
  });

  it('a floor turns a low d20 into the floor (Master Thief: 10), shown in the detail', () => {
    const floor = { value: 10, label: 'Master Thief' };
    const low = rollD20([{ label: 'Agi', value: 3 }], dice([4, 20]), { floor });
    expect(low.total).toBe(13);
    expect(low.natural).toBe(4);
    expect(low.detail).toBe('d20 (4 → 10, Master Thief) + Agi 3 = 13');
    const high = rollD20([{ label: 'Agi', value: 3 }], dice([15, 20]), { floor });
    expect(high.detail).toBe('d20 (15) + Agi 3 = 18');
  });
});
