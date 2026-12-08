import classesJson from '../../../public/data/classes.json';
import racesJson from '../../../public/data/races.json';
import weaponsJson from '../../../public/data/weapons.json';
import { AttributeId, ClassesData, RacesData, WeaponsData } from '../models';
import { AttackContext, critMin, isProficientWith, weaponDamage, weaponHitParts } from './attacks';
import { formatDamage } from './dice-expression';
import { raceModifiers } from './race-modifiers';

const weapons = (weaponsJson as WeaponsData).weapons;
const classes = (classesJson as ClassesData).classes;
const races = (racesJson as RacesData).races;
const weapon = (id: string) => weapons.find((w) => w.id === id)!;
const profs = (id: string) => classes.find((c) => c.id === id)!.weaponProficiencies;

const MODS: Record<AttributeId, number> = {
  strength: 3,
  intelligence: 0,
  willpower: 0,
  agility: 1,
  speed: 2,
  endurance: 1,
  personality: 0,
  luck: 0,
};

function context(overrides: Partial<AttackContext> = {}): AttackContext {
  return {
    mods: MODS,
    proficiencyBonus: 2,
    fatigueMod: -1,
    encumbrance: 'Light',
    modifiers: [],
    weaponProficiencies: profs('warrior'),
    warwyrd: null,
    ...overrides,
  };
}

describe('weaponHitParts', () => {
  it('is d20 + Str + Prof + Fatigue for a longsword', () => {
    expect(weaponHitParts(weapon('iron-longsword'), context())).toEqual([
      { label: 'Str', value: 3 },
      { label: 'Prof', value: 2 },
      { label: 'Fatigue', value: -1 },
    ]);
  });

  it('uses each skill’s attribute: Short Blade Speed, Spear Endurance, Marksman Agility', () => {
    const first = (id: string) => weaponHitParts(weapon(id), context())[0].label;
    expect(first('iron-dagger')).toBe('Spd');
    expect(first('iron-spear')).toBe('End');
    expect(first('chitin-short-bow')).toBe('Agi');
  });

  it('leaves out proficiency when the class lacks the weapon skill (Mage with a longsword)', () => {
    const parts = weaponHitParts(
      weapon('iron-longsword'),
      context({ weaponProficiencies: profs('mage') }),
    );
    expect(parts.find((p) => p.label === 'Prof')).toBeUndefined();
  });

  it('adds the racial weapon bonus to hit (Redguard Long Blade +3)', () => {
    const ctx = context({
      modifiers: raceModifiers(
        races.find((r) => r.id === 'redguard')!,
        'male',
      ),
    });
    expect(weaponHitParts(weapon('iron-longsword'), ctx)).toContainEqual({
      label: 'Racial',
      value: 3,
    });
  });

  it('adds the Warwyrd to melee hit rolls only', () => {
    const ctx = context({ warwyrd: 4 });
    expect(weaponHitParts(weapon('iron-longsword'), ctx)).toContainEqual({
      label: 'Warwyrd',
      value: 4,
    });
    expect(weaponHitParts(weapon('chitin-short-bow'), ctx).map((p) => p.label)).not.toContain(
      'Warwyrd',
    );
  });
});

describe('isProficientWith', () => {
  it('limits the Monk to one-handed Blunt Weapons and thrown Marksman weapons', () => {
    const monk = profs('monk');
    expect(isProficientWith(weapon('iron-club'), monk)).toBe(true);
    expect(isProficientWith(weapon('iron-warhammer'), monk)).toBe(false);
    expect(isProficientWith(weapon('iron-throwing-knife'), monk)).toBe(true);
    expect(isProficientWith(weapon('chitin-short-bow'), monk)).toBe(false);
  });
});

describe('weaponDamage', () => {
  it('is the die + material bonus + attribute mod (Armory: Daedric Longsword 1d8 + 4)', () => {
    expect(formatDamage(weaponDamage(weapon('daedric-longsword'), MODS))).toBe('1d8 + 7');
  });

  it('uses the weapon’s own damage attribute (short bow: Agility, not Strength)', () => {
    const parts = weaponDamage(weapon('chitin-short-bow'), MODS).parts;
    expect(parts).toEqual([{ label: 'Agi', value: 1 }]);
  });
});

describe('critMin', () => {
  it('is 19 for Keen weapons and 20 otherwise', () => {
    const keen = weapons.find((w) => w.properties.includes('Keen'))!;
    expect(critMin(keen)).toBe(19);
    expect(critMin(weapon('iron-longsword'))).toBe(20);
  });
});
