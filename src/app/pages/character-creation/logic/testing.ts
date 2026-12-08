/**
 * Test helpers for the creation logic: the real rules data and a complete set of choices.
 * Only specs import this file, so the JSON never reaches the app bundle.
 */
import birthsignsJson from '../../../../../public/data/birthsigns.json';
import classesJson from '../../../../../public/data/classes.json';
import racesJson from '../../../../../public/data/races.json';
import skillsJson from '../../../../../public/data/skills.json';
import spellsJson from '../../../../../public/data/spells.json';
import {
  AttributeDiceSet,
  BirthsignsData,
  ClassesData,
  CreationChoices,
  RacesData,
  SkillsData,
  SpellsData,
} from '../../../models';
import { CreationData, emptyChoices } from './creation-data';

export const testData: CreationData = {
  races: (racesJson as RacesData).races,
  classes: (classesJson as ClassesData).classes,
  birthsigns: (birthsignsJson as BirthsignsData).birthsigns,
  skills: skillsJson as SkillsData,
  spells: spellsJson as SpellsData,
};

/** Eight sets scoring 15, 14, 13, 12, 11, 10, 9, 8 (the first die is always dropped). */
export function testPool(): AttributeDiceSet[] {
  return [15, 14, 13, 12, 11, 10, 9, 8].map((score) => {
    const high = Math.min(6, score - 2);
    const rest = score - high;
    const mid = Math.ceil(rest / 2);
    return { dice: [1, high, mid, rest - mid], dropped: 0 };
  });
}

/** A finished Mage: High Elf male, The Mage, every attribute typed as 12, two skills. */
export function completeChoices(overrides: Partial<CreationChoices> = {}): CreationChoices {
  return {
    ...emptyChoices(),
    name: 'Fargoth the Bold',
    raceId: 'high-elf',
    sex: 'male',
    classId: 'mage',
    birthsignId: 'the-mage',
    baseAttributes: Object.fromEntries(
      testData.skills.attributeOrder.map((a) => [a, { method: 'manual', value: 12 }]),
    ),
    chosenSkillProficiencies: ['lore', 'insight'],
    currentStep: 'review',
    furthestStep: 'review',
    ...overrides,
  };
}
