import racesJson from '../../../public/data/races.json';
import skillsJson from '../../../public/data/skills.json';
import { AttributeId, RacesData, SkillsData } from '../models';
import {
  attributeCheckParts,
  initiativeParts,
  passiveParts,
  RollContext,
  savingThrowParts,
  skillCheckParts,
} from './checks';
import { raceModifiers } from './race-modifiers';

const races = (racesJson as RacesData).races;
const skills = (skillsJson as SkillsData).skills;
const skill = (id: string) => skills.find((s) => s.id === id)!;
const race = (id: string) => races.find((r) => r.id === id)!;

function mods(values: Partial<Record<AttributeId, number>> = {}): Record<AttributeId, number> {
  return {
    strength: 0,
    intelligence: 0,
    willpower: 0,
    agility: 0,
    speed: 0,
    endurance: 0,
    personality: 0,
    luck: 0,
    ...values,
  };
}

function context(overrides: Partial<RollContext> = {}): RollContext {
  return {
    mods: mods(),
    proficiencyBonus: 2,
    fatigueMod: 0,
    encumbrance: 'Light',
    modifiers: [],
    ...overrides,
  };
}

describe('skillCheckParts', () => {
  it('adds the attribute mod, proficiency and the fatigue band modifier', () => {
    const ctx = context({ mods: mods({ speed: 2 }), fatigueMod: 1 });
    expect(
      skillCheckParts(skill('athletics'), ctx, { proficient: true, expertise: false }),
    ).toEqual([
      { label: 'Spd', value: 2 },
      { label: 'Prof', value: 2 },
      { label: 'Fatigue', value: 1 },
    ]);
  });

  it('doubles proficiency with expertise (Thief)', () => {
    const parts = skillCheckParts(skill('security'), context({ proficiencyBonus: 3 }), {
      proficient: true,
      expertise: true,
    });
    expect(parts).toContainEqual({ label: 'Expertise', value: 6 });
  });

  it('adds the racial skill bonus (Khajiit Acrobatics +3)', () => {
    const ctx = context({ modifiers: raceModifiers(race('khajiit'), 'male') });
    const parts = skillCheckParts(skill('acrobatics'), ctx, {
      proficient: false,
      expertise: false,
    });
    expect(parts).toContainEqual({ label: 'Racial', value: 3 });
  });

  it('uses the higher of Strength and Speed for Hand-to-hand', () => {
    const ctx = context({ mods: mods({ strength: 1, speed: 3 }) });
    const parts = skillCheckParts(skill('hand-to-hand'), ctx, {
      proficient: false,
      expertise: false,
    });
    expect(parts[0]).toEqual({ label: 'Spd', value: 3 });
  });

  it('takes 1 off Agility skills when Heavy or Overloaded', () => {
    const ctx = context({ mods: mods({ agility: 2 }), encumbrance: 'Heavy' });
    const parts = skillCheckParts(skill('sneak'), ctx, { proficient: false, expertise: false });
    expect(parts).toEqual([
      { label: 'Agi', value: 2 },
      { label: 'Encumbrance', value: -1 },
    ]);
  });

  it('always shows the attribute mod, even at 0, and leaves out the other zeros', () => {
    const parts = skillCheckParts(skill('lore'), context(), {
      proficient: false,
      expertise: false,
    });
    expect(parts).toEqual([{ label: 'Int', value: 0 }]);
  });
});

describe('savingThrowParts', () => {
  it('adds proficiency only for the class saving throws', () => {
    const ctx = context({ mods: mods({ strength: 3 }), fatigueMod: -1 });
    expect(savingThrowParts('strength', ctx, true)).toEqual([
      { label: 'Str', value: 3 },
      { label: 'Prof', value: 2 },
      { label: 'Fatigue', value: -1 },
    ]);
    expect(savingThrowParts('strength', ctx, false)).not.toContainEqual({
      label: 'Prof',
      value: 2,
    });
  });

  it('adds nothing for fatigue when collapsed (no band modifier)', () => {
    const parts = savingThrowParts('endurance', context({ fatigueMod: null }), false);
    expect(parts).toEqual([{ label: 'End', value: 0 }]);
  });
});

describe('attributeCheckParts', () => {
  it('is the mod plus the fatigue band modifier', () => {
    const ctx = context({ mods: mods({ luck: -1 }), fatigueMod: -2 });
    expect(attributeCheckParts('luck', ctx)).toEqual([
      { label: 'Lck', value: -1 },
      { label: 'Fatigue', value: -2 },
    ]);
  });
});

describe('initiativeParts', () => {
  it('is d20 + Agility mod only: no fatigue, no encumbrance', () => {
    expect(initiativeParts(2)).toEqual([{ label: 'Agi', value: 2 }]);
  });
});

describe('passiveParts (Basic Rules: Passive Perception and Bargaining)', () => {
  it('Passive Perception = 10 + Luck mod + Prof if proficient, with no fatigue', () => {
    const ctx = context({ mods: mods({ luck: 1 }), fatigueMod: 1 });
    expect(passiveParts(skill('perception'), ctx, { proficient: true, expertise: false })).toEqual([
      { label: 'Base', value: 10 },
      { label: 'Lck', value: 1 },
      { label: 'Prof', value: 2 },
    ]);
  });

  it('Bargaining = 10 + Personality mod + other modifiers (Imperial Mercantile +2)', () => {
    const ctx = context({
      mods: mods({ personality: -1 }),
      modifiers: raceModifiers(race('imperial'), 'male'),
    });
    expect(passiveParts(skill('mercantile'), ctx, { proficient: false, expertise: false })).toEqual(
      [
        { label: 'Base', value: 10 },
        { label: 'Per', value: -1 },
        { label: 'Racial', value: 2 },
      ],
    );
  });

  it('doubles proficiency with expertise', () => {
    const parts = passiveParts(skill('perception'), context(), {
      proficient: true,
      expertise: true,
    });
    expect(parts).toContainEqual({ label: 'Expertise', value: 4 });
  });
});
