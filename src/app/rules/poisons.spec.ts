import weaponsJson from '../../../public/data/weapons.json';
import { PotionEffect, WeaponsData } from '../models';
import {
  canBeCoated,
  coatAction,
  coating,
  coatProblem,
  coatWeapon,
  poisonDC,
  poisonDamage,
  poisonHitText,
  PotionInfo,
  withoutPoison,
} from './poisons';

const weapons = (weaponsJson as WeaponsData).weapons;
const weapon = (type: string) => weapons.find((w) => w.type === type)!;

const paralyze: PotionEffect = {
  effect: 'Paralyze',
  quality: 'Standard',
  strength: 'yes',
  durationRounds: 5,
  harmful: true,
};
const heal: PotionEffect = {
  effect: 'Restore Health',
  quality: 'Standard',
  strength: '3d6',
  durationRounds: null,
  harmful: false,
};
const standardParalyze: PotionInfo = {
  name: 'Standard Paralyze',
  quality: 'Standard',
  poison: true,
  effects: [paralyze],
};

describe('which potions can coat a blade', () => {
  it('takes poisons (every effect harmful)', () => {
    expect(coatProblem(standardParalyze)).toBeNull();
  });

  it('refuses a mixed potion with the reason', () => {
    const mixed = { ...standardParalyze, poison: false, effects: [heal, paralyze] };
    expect(coatProblem(mixed)).toMatch(/can't coat a blade/);
  });

  it('refuses a helpful potion', () => {
    expect(coatProblem({ ...standardParalyze, poison: false, effects: [heal] })).toMatch(
      /Only a poison/,
    );
  });
});

describe('which weapons can be coated', () => {
  it('takes melee weapons', () => {
    expect(canBeCoated(weapon('Dagger'), 'weapon')).toBe(true);
    expect(canBeCoated(weapon('Longsword'), 'weapon')).toBe(true);
  });

  it('refuses ranged and thrown weapons and ammunition', () => {
    expect(canBeCoated(weapon('Short Bow'), 'weapon')).toBe(false);
    expect(canBeCoated(weapon('Throwing Star'), 'ammunition')).toBe(false);
    expect(canBeCoated(weapon('Dart'), 'weapon')).toBe(false);
    expect(canBeCoated(null, 'weapon')).toBe(false);
  });
});

describe('poison DC and action', () => {
  it('goes by quality: Bargain 10 ... Exclusive 14', () => {
    expect(poisonDC('Bargain', false, 3)).toBe(10);
    expect(poisonDC('Standard', false, 3)).toBe(12);
    expect(poisonDC('Exclusive', false, 3)).toBe(14);
  });

  it('adds the proficiency bonus with Poisoner', () => {
    expect(poisonDC('Standard', true, 3)).toBe(15);
    expect(coating(standardParalyze, true, 2).dc).toBe(14);
  });

  it('is an action, a bonus action with Poisoner', () => {
    expect(coatAction(false)).toBe('an action');
    expect(coatAction(true)).toBe('a bonus action');
  });
});

describe('coatings', () => {
  const coat = coating(standardParalyze, false, 2);

  it('puts one poison on a weapon, replacing the old one', () => {
    const once = coatWeapon({}, 'dagger', coat);
    const again = coatWeapon(once, 'dagger', { ...coat, name: 'Cheap Burden', dc: 11 });
    expect(Object.keys(again)).toEqual(['dagger']);
    expect(again['dagger'].name).toBe('Cheap Burden');
  });

  it('is spent on a hit, wiped or when the weapon is sheathed (removed)', () => {
    const poisons = coatWeapon(coatWeapon({}, 'dagger', coat), 'sword', coat);
    expect(Object.keys(withoutPoison(poisons, 'dagger'))).toEqual(['sword']);
    expect(withoutPoison(poisons, 'axe')).toBe(poisons);
  });

  it('tells the target its save, the effects and the repeated save against Paralyze', () => {
    expect(poisonHitText(coat)).toBe(
      'Poison (Standard Paralyze): the target makes an Endurance save DC 12; on a failure: Paralyze for 5 rounds. A paralyzed target repeats the save at the end of each of its turns.',
    );
  });
});

describe('poisonDamage', () => {
  const effect = (name: string, strength: string | null): PotionEffect => ({
    effect: name,
    quality: 'Standard',
    strength,
    durationRounds: null,
    harmful: true,
  });

  it('rolls 3d6 for a Standard Poison', () => {
    const [damage] = poisonDamage({
      name: 'Standard Poison',
      effects: [effect('Poison', '3d6')],
      dc: 12,
    });
    expect(damage.label).toBe('3d6 poison');
    expect(damage.formula.dice).toEqual({ count: 3, sides: 6, modifier: 0 });
  });

  it('keeps a Calcinator bonus on a brewed poison', () => {
    const damage = poisonDamage({ name: 'Brew', effects: [effect('Poison', '3d6 + 2')], dc: 12 });
    expect(damage.map((d) => d.label)).toEqual(['3d6 + 2 poison']);
  });

  it('has nothing to roll for Paralyze or a strength that is not dice', () => {
    expect(poisonDamage({ name: 'Standard Paralyze', effects: [paralyze], dc: 12 })).toEqual([]);
    expect(
      poisonDamage({ name: 'X', effects: [effect('Drain Health', 'all of it')], dc: 12 }),
    ).toEqual([]);
  });
});
