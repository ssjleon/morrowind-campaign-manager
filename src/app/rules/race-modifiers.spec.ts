import { Race } from '../models';
import { raceModifiers } from './race-modifiers';

// Race entries copied from public/data/races.json (Basic Rules), trimmed to the fields used.
const highElf: Race = {
  id: 'high-elf',
  name: 'High Elf',
  description: '',
  skillBonuses: [
    { skill: 'Destruction', value: 2 },
    { skill: 'Enchant', value: 2 },
    { skill: 'Alchemy', value: 2 },
    { skill: 'Alteration', value: 1 },
    { skill: 'Conjuration', value: 1 },
    { skill: 'Illusion', value: 1 },
  ],
  attributeBonuses: {
    male: [
      { attribute: 'intelligence', value: 1 },
      { attribute: 'strength', value: -1 },
      { attribute: 'speed', value: -1 },
    ],
    female: [
      { attribute: 'intelligence', value: 1 },
      { attribute: 'strength', value: -1 },
      { attribute: 'endurance', value: -1 },
    ],
  },
  magickaPercent: 150,
  immunities: [],
  resistances: [],
  weaknesses: ['fire', 'frost', 'shock', 'magicka (non-elemental)', 'poison spells'],
  restrictions: [],
  traits: [],
};

// For these races only the defenses matter, so the other fields are emptied.
const emptyRace: Race = {
  ...highElf,
  skillBonuses: [],
  attributeBonuses: { male: [], female: [] },
  magickaPercent: 0,
  weaknesses: [],
};
const argonian: Race = { ...emptyRace, id: 'argonian', name: 'Argonian', immunities: ['poison'] };
const breton: Race = {
  ...emptyRace,
  id: 'breton',
  name: 'Breton',
  resistances: ['magicka (non-elemental)'],
};

const noMagickaRace: Race = { ...highElf, id: 'test', skillBonuses: [], magickaPercent: 0 };

const defenseTypes = ['immunity', 'resistance', 'weakness'];
const defenses = (race: Race) =>
  raceModifiers(race, 'male').filter((m) => defenseTypes.includes(m.type));

describe('raceModifiers', () => {
  it('converts a male High Elf: Int +1, Str -1, Spd -1, skills, magicka +150%, weaknesses', () => {
    expect(raceModifiers(highElf, 'male')).toEqual([
      { type: 'attribute', attribute: 'intelligence', value: 1 },
      { type: 'attribute', attribute: 'strength', value: -1 },
      { type: 'attribute', attribute: 'speed', value: -1 },
      { type: 'skill', skill: 'Destruction', value: 2 },
      { type: 'skill', skill: 'Enchant', value: 2 },
      { type: 'skill', skill: 'Alchemy', value: 2 },
      { type: 'skill', skill: 'Alteration', value: 1 },
      { type: 'skill', skill: 'Conjuration', value: 1 },
      { type: 'skill', skill: 'Illusion', value: 1 },
      { type: 'magickaPercent', value: 150 },
      { type: 'weakness', to: 'fire' },
      { type: 'weakness', to: 'frost' },
      { type: 'weakness', to: 'shock' },
      { type: 'weakness', to: 'magicka (non-elemental)' },
      { type: 'weakness', to: 'poison spells' },
    ]);
  });

  it('gives an Argonian immunity to poison', () => {
    expect(defenses(argonian)).toEqual([{ type: 'immunity', to: 'poison' }]);
  });

  it('gives a Breton resistance to magicka (non-elemental)', () => {
    expect(defenses(breton)).toEqual([{ type: 'resistance', to: 'magicka (non-elemental)' }]);
  });

  it('gives a High Elf weakness to fire, frost, shock, magicka and poison spells', () => {
    expect(defenses(highElf)).toEqual([
      { type: 'weakness', to: 'fire' },
      { type: 'weakness', to: 'frost' },
      { type: 'weakness', to: 'shock' },
      { type: 'weakness', to: 'magicka (non-elemental)' },
      { type: 'weakness', to: 'poison spells' },
    ]);
  });

  it('uses the attribute bonuses for the given sex', () => {
    const attributes = raceModifiers(highElf, 'female').filter((m) => m.type === 'attribute');
    expect(attributes).toEqual([
      { type: 'attribute', attribute: 'intelligence', value: 1 },
      { type: 'attribute', attribute: 'strength', value: -1 },
      { type: 'attribute', attribute: 'endurance', value: -1 },
    ]);
  });

  it('leaves out magicka when the race has no magicka bonus', () => {
    const modifiers = raceModifiers(noMagickaRace, 'male');
    expect(modifiers.some((m) => m.type === 'magickaPercent')).toBe(false);
  });
});
