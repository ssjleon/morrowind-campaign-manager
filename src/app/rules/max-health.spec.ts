import { baseMagicka } from './magicka';
import { healthByLevel, maxHealth } from './max-health';

describe('maxHealth', () => {
  it('is the level 1 health at level 1 (d12 + End 2 + Str 3 = 17)', () => {
    expect(maxHealth('d12', [2], 3, [])).toBe(17);
  });

  it('adds each later level’s roll + Endurance mod', () => {
    expect(maxHealth('d12', [2, 2, 2], 3, [7, 4])).toBe(17 + 9 + 6);
  });

  it('adds at least 1 per level', () => {
    expect(maxHealth('d8', [-3, -3], 0, [1])).toBe(5 + 1);
  });
});

describe('maxHealth with the Endurance mod of each level', () => {
  it('an Endurance increase at level 4 raises levels 4 and up only', () => {
    // d10, End 15 (+2) at levels 1-3, 17 (+3) from level 4 (single ASI), Str +1, rolls of 6.
    const endMods = [2, 2, 2, 3, 3];
    expect(healthByLevel('d10', endMods, 1, [6, 6, 6, 6])).toEqual([13, 8, 8, 9, 9]);
    expect(maxHealth('d10', endMods, 1, [6, 6, 6, 6])).toBe(47);
    // Not retroactive: the current +3 for every level would give 13 + 1 + 4 × 9 = 50.
  });

  it('uses the last mod given when the list is short', () => {
    expect(maxHealth('d8', [1], 0, [5, 2])).toBe(9 + 6 + 3);
  });
});

describe('baseMagicka by level', () => {
  it('adds half Intelligence + Intelligence mod at each level after the first', () => {
    expect(baseMagicka(16)).toBe(19);
    expect(baseMagicka([16, 16, 16])).toBe(19 + 11 + 11);
  });
});
