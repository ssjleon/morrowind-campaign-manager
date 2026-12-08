import rules from '../../../public/data/rules.json';
import { proficiencyBonus } from './proficiency';

describe('proficiencyBonus', () => {
  it('matches every row of the rules.json table', () => {
    for (const { levels, bonus } of rules.proficiencyBonus) {
      const [from, to] = levels;
      for (let level = from; level <= to; level++) {
        expect(proficiencyBonus(level)).toBe(bonus);
      }
    }
  });

  it.each([
    [1, 2],
    [4, 2],
    [5, 3],
    [17, 6],
    [20, 6],
  ])('level %i gives +%i', (level, bonus) => {
    expect(proficiencyBonus(level)).toBe(bonus);
  });

  it('rejects levels outside 1-20', () => {
    expect(() => proficiencyBonus(0)).toThrow(RangeError);
    expect(() => proficiencyBonus(21)).toThrow(RangeError);
  });
});
