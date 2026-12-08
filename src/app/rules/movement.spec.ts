import rules from '../../../public/data/rules.json';
import { movement, movementWithLoad } from './movement';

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

describe('movementWithLoad', () => {
  it('halves movement when Overloaded, in whole 5 ft squares', () => {
    expect(movementWithLoad(0, 'Heavy')).toBe(30);
    expect(movementWithLoad(0, 'Overloaded')).toBe(15);
    expect(movementWithLoad(1, 'Overloaded')).toBe(20);
    expect(movementWithLoad(-2, 'Overloaded')).toBe(5);
  });
});
