import rules from '../../../public/data/rules.json';
import { movement } from './movement';

describe('movement', () => {
  it('uses the base and step from rules.json', () => {
    expect(movement(0)).toBe(rules.movement.base);
    expect(movement(1) - movement(0)).toBe(rules.movement.perSpeedMod);
  });

  it.each([
    [0, 30],
    [2, 50],
    [-1, 20],
  ])('Speed mod %i gives %i ft', (mod, ft) => {
    expect(movement(mod)).toBe(ft);
  });

  it('never drops below 5 ft', () => {
    expect(movement(-4)).toBe(5);
  });
});
