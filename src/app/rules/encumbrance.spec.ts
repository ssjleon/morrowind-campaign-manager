import { carryingCapacity, encumbranceTier } from './encumbrance';

describe('carryingCapacity', () => {
  it.each([
    [8, 200],
    [10, 250],
    [16, 400],
  ])('Strength %i can carry %i', (strength, capacity) => {
    expect(carryingCapacity(strength)).toBe(capacity);
  });
});

describe('encumbranceTier', () => {
  // Strength 16: capacity 400, so the tiers end at 100, 200 and 300.
  const capacity = carryingCapacity(16);

  it.each([
    [0, 'Light'],
    [100, 'Light'], // 25%
    [101, 'Burdened'],
    [200, 'Burdened'], // 50%
    [201, 'Heavy'],
    [300, 'Heavy'], // 75%
    [301, 'Overloaded'],
    [800, 'Overloaded'],
  ])('%i of 400 is %s', (weight, tier) => {
    expect(encumbranceTier(weight, capacity)).toBe(tier);
  });

  it('handles fractional weights between whole percentages', () => {
    expect(encumbranceTier(100.5, capacity)).toBe('Burdened'); // 25.1%
  });

  it('a full Steel set (103 weight) is Burdened for Strength 10 and Light for Strength 18', () => {
    // Steel cuirass 30 + helm 5 + 2 pauldrons 20 + 2 gauntlets 10 + greaves 18 + boots 20 = 103
    expect(encumbranceTier(103, carryingCapacity(10))).toBe('Burdened'); // 41% of 250
    expect(encumbranceTier(103, carryingCapacity(18))).toBe('Light'); // 23% of 450
  });
});
