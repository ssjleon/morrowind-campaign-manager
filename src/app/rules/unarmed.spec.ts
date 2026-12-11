import { AttributeId } from '../models';
import { hitAttribute, weaponDamage } from './attacks';
import { formatDamage, rollDamage } from './dice-expression';
import { unarmedStrikes } from './unarmed';

const mods = (strength: number, speed: number): Record<AttributeId, number> => ({
  strength,
  intelligence: 0,
  willpower: 0,
  agility: 0,
  speed,
  endurance: 0,
  personality: 0,
  luck: 0,
});

describe('unarmedStrikes', () => {
  it('without Martial Arts: 1 + the higher of Str and Spd mod, no dice', () => {
    const m = mods(1, 3);
    const [strike] = unarmedStrikes(m, null, []);
    expect(hitAttribute(strike, m)).toBe('speed');
    const damage = weaponDamage(strike, m);
    expect(damage.parts).toEqual([
      { label: 'Unarmed', value: 1 },
      { label: 'Spd', value: 3 },
    ]);
    expect(formatDamage(damage)).toBe('4');
    expect(rollDamage(damage, () => 0.5).detail).toBe('Unarmed 1 + Spd 3 = 4');
    // A critical has no dice to double.
    expect(rollDamage(damage, () => 0.5, true).total).toBe(4);
  });

  it('Strength wins a tie; Martial Arts uses its die', () => {
    const m = mods(2, 2);
    const [strike] = unarmedStrikes(m, '1d6', []);
    expect(strike.name).toBe('Unarmed strike (Martial Arts)');
    expect(formatDamage(weaponDamage(strike, m))).toBe('1d6 + 2');
    expect(weaponDamage(strike, m).parts).toEqual([{ label: 'Str', value: 2 }]);
  });

  it('racial attacks keep their own attribute (Claws: Spd)', () => {
    const m = mods(4, 1);
    const [, claws] = unarmedStrikes(m, null, [
      { label: 'Claws', dice: '2d6', attribute: 'speed' },
    ]);
    expect(claws.id).toBe('unarmed:claws');
    expect(hitAttribute(claws, m)).toBe('strength');
    expect(formatDamage(weaponDamage(claws, m))).toBe('2d6 + 1');
  });
});
