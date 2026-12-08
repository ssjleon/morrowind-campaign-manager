import { baseMagicka } from './magicka';
import { maxHealth } from './max-health';

describe('maxHealth', () => {
  it('is the level 1 health at level 1 (d12 + End 2 + Str 3 = 17)', () => {
    expect(maxHealth('d12', 2, 3, [])).toBe(17);
  });

  it('adds each later level’s roll + Endurance mod', () => {
    expect(maxHealth('d12', 2, 3, [7, 4])).toBe(17 + 9 + 6);
  });

  it('adds at least 1 per level', () => {
    expect(maxHealth('d8', -3, 0, [1])).toBe(5 + 1);
  });
});

describe('baseMagicka by level', () => {
  it('adds Intelligence + Intelligence mod again at each level', () => {
    expect(baseMagicka(16)).toBe(19);
    expect(baseMagicka(16, 3)).toBe(57);
  });
});
