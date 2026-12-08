import { startingHealth } from './health';

describe('startingHealth', () => {
  // Level 1 = hit die max + Endurance mod + Strength mod (Basic Rules, Derived Attributes).
  it.each([
    ['d12', 2, 3, 17], // Combat
    ['d10', 1, 0, 11], // Stealth
    ['d8', 0, -1, 7], // Magic
  ] as const)('%s with End %i, Str %i gives %i', (die, end, str, expected) => {
    expect(startingHealth(die, end, str)).toBe(expected);
  });

  it('never goes below 1', () => {
    expect(startingHealth('d8', -5, -4)).toBe(1);
  });
});
