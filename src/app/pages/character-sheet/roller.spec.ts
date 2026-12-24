import { DamageFormula } from '../../rules/dice-expression';
import { labelled } from './roller';

describe('damage lines in the Journal', () => {
  const formula: DamageFormula = { dice: { count: 1, sides: 12, modifier: 0 }, parts: [] };
  const line = (label: string, f = formula) => labelled({ label, formula: f }, '1d12 (3) = 3');

  it('name the roll once, without its dice in front of them again', () => {
    expect(line('1d12 fire')).toBe('fire: 1d12 (3) = 3');
    expect(line('Ember strike 1d12 fire')).toBe('Ember strike fire: 1d12 (3) = 3');
    expect(line('1d12')).toBe('1d12 (3) = 3');
    expect(line('Iron Longsword')).toBe('Iron Longsword: 1d12 (3) = 3');
  });
});
