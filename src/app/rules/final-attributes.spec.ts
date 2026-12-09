import birthsignsJson from '../../../public/data/birthsigns.json';
import racesJson from '../../../public/data/races.json';
import { AttributeScores, BirthsignsData, RacesData } from '../models';
import {
  attributeBonus,
  finalAttribute,
  finalAttributes,
  improvementBonus,
} from './final-attributes';
import { raceModifiers } from './race-modifiers';

const races = (racesJson as RacesData).races;
const birthsigns = (birthsignsJson as BirthsignsData).birthsigns;
const race = (id: string) => races.find((r) => r.id === id)!;
const sign = (id: string) => birthsigns.find((b) => b.id === id)!;

const tens: AttributeScores = {
  strength: 10,
  intelligence: 10,
  willpower: 10,
  agility: 10,
  speed: 10,
  endurance: 10,
  personality: 10,
  luck: 10,
};

describe('attributeBonus', () => {
  it('depends on sex: Nord male +1 Endurance, Nord female +1 Willpower instead', () => {
    expect(attributeBonus(raceModifiers(race('nord'), 'male'), 'endurance')).toBe(1);
    expect(attributeBonus(raceModifiers(race('nord'), 'female'), 'endurance')).toBe(0);
    expect(attributeBonus(raceModifiers(race('nord'), 'female'), 'willpower')).toBe(1);
  });

  it('adds race and birthsign together: Orc male + The Lady gives Endurance +2 +2', () => {
    const modifiers = [...raceModifiers(race('orc'), 'male'), ...sign('the-lady').modifiers];
    expect(attributeBonus(modifiers, 'endurance')).toBe(4);
    expect(attributeBonus(modifiers, 'personality')).toBe(-1 + 2);
  });
});

describe('finalAttribute', () => {
  it('adds +1 for each favored attribute (Classes, "How classes work")', () => {
    expect(finalAttribute(14, 'strength', [], ['strength', 'endurance'])).toBe(15);
    expect(finalAttribute(14, 'agility', [], ['strength', 'endurance'])).toBe(14);
  });

  it('keeps scores within 1-30 (Basic Rules)', () => {
    const minus = [{ type: 'attribute' as const, attribute: 'luck' as const, value: -5 }];
    const plus = [{ type: 'attribute' as const, attribute: 'luck' as const, value: 20 }];
    expect(finalAttribute(3, 'luck', minus, [])).toBe(1);
    expect(finalAttribute(18, 'luck', plus, ['luck'])).toBe(30);
  });
});

describe('finalAttributes', () => {
  it('High Elf male, The Steed, Mage: every bonus in one place', () => {
    const modifiers = [...raceModifiers(race('high-elf'), 'male'), ...sign('the-steed').modifiers];
    expect(finalAttributes(tens, modifiers, ['intelligence', 'willpower'])).toEqual({
      strength: 9, // High Elf male -1
      intelligence: 12, // +1 race, +1 favored
      willpower: 11, // favored
      agility: 10,
      speed: 11, // -1 race, +2 The Steed
      endurance: 10,
      personality: 10,
      luck: 10,
    });
  });
});

describe('attribute score improvements', () => {
  const asis = [
    { level: 4, kind: 'single' as const, attribute: 'strength' as const },
    {
      level: 8,
      kind: 'pair' as const,
      attributes: ['strength', 'agility'] as ['strength', 'agility'],
    },
  ];

  it('adds +2 for a single and +1 to each of a pair, from the level they were taken', () => {
    expect(improvementBonus(asis, 'strength', 3)).toBe(0);
    expect(improvementBonus(asis, 'strength', 4)).toBe(2);
    expect(improvementBonus(asis, 'strength', 8)).toBe(3);
    expect(improvementBonus(asis, 'agility', 8)).toBe(1);
    expect(improvementBonus(asis, 'luck', 20)).toBe(0);
  });

  it('raises the final score (and so the modifier), still at most 30', () => {
    const scores = finalAttributes(tens, [], [], asis, 8);
    expect(scores.strength).toBe(13);
    expect(scores.agility).toBe(11);
    expect(finalAttribute(29, 'strength', [], ['strength'], 3)).toBe(30);
  });
});
