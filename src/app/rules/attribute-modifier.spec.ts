import { attributeModifier } from './attribute-modifier';

describe('attributeModifier', () => {
  it.each([
    [3, -4],
    [8, -1],
    [9, -1],
    [10, 0],
    [11, 0],
    [12, 1],
    [13, 1],
    [14, 2],
    [18, 4],
    [20, 5],
  ])('a score of %i gives %i', (score, mod) => {
    expect(attributeModifier(score)).toBe(mod);
  });
});
