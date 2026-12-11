import { rollD20 } from './d20';
import { formatBonus } from './roll-parts';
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
