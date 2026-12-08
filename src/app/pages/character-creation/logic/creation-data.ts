import {
  AttributeId,
  Birthsign,
  CharacterClass,
  CreationChoices,
  DraftRoll,
  Race,
  Roll,
  SkillsData,
  SpellsData,
} from '../../../models';
import { isValidStoredRoll } from '../../../rules/rolls';

/** The rules data the wizard needs, loaded once from public/data/. */
export interface CreationData {
  races: Race[];
  classes: CharacterClass[];
  birthsigns: Birthsign[];
  skills: SkillsData;
  spells: SpellsData;
}

/** The Warrior birthsign's id: the only sign with a creation roll (Warwyrd). */
export const WARRIOR_SIGN = 'the-warrior';

/** A new character: nothing chosen yet, on the first step. */
export function emptyChoices(): CreationChoices {
  return {
    name: '',
    raceId: null,
    sex: null,
    classId: null,
    fightingStyle: null,
    birthsignId: null,
    birthsignRoll: null,
    warwyrdDice: null,
    attributePool: null,
    baseAttributes: {},
    chosenSkillProficiencies: [],
    expertiseSkillIds: [],
    currentStep: 'race',
    furthestStep: 'race',
  };
}

export function findRace(data: CreationData, id: string | null): Race | undefined {
  return data.races.find((r) => r.id === id);
}

export function findClass(data: CreationData, id: string | null): CharacterClass | undefined {
  return data.classes.find((c) => c.id === id);
}

export function findBirthsign(data: CreationData, id: string | null): Birthsign | undefined {
  return data.birthsigns.find((b) => b.id === id);
}

/**
 * The Warwyrd as a finished Roll, or null while it is missing or not valid (e.g. a typed
 * 5, or "Enter my own roll" with nothing typed yet).
 */
export function finishedWarwyrd(roll: DraftRoll | null): Roll | null {
  if (!roll || roll.value === null) return null;
  const finished: Roll = { method: roll.method, value: roll.value };
  return isValidStoredRoll('warwyrd', finished) ? finished : null;
}

/** The eight attributes in book order. */
export function attributeOrder(data: CreationData): AttributeId[] {
  return data.skills.attributeOrder;
}

/** A skill's display name from its id, e.g. "light-armor" → "Light Armor". */
export function skillName(data: CreationData, id: string): string {
  return data.skills.skills.find((s) => s.id === id)?.name ?? id;
}
