/**
 * Everything a character is proficient in: the class, plus the subclass's grants from
 * level 3 (when the subclass is picked), plus Block from the race (Basic Rules, Block:
 * "Your race may grant you proficiency in Block even if your class does not": a racial
 * Block bonus). Pure.
 */
import {
  ArmorType,
  AttributeId,
  CharacterClass,
  Modifier,
  SpellSchool,
  Subclass,
  WeaponProficiency,
} from '../models';

/** Subclasses are picked at level 3; their grants count from then on. */
export const SUBCLASS_LEVEL = 3;

export interface Proficiencies {
  /** Armor types the character can wear (no armor is always allowed). */
  armor: ArmorType[];
  /** Block: shields of a type in `armor`. */
  block: boolean;
  weapons: WeaponProficiency[];
  schools: SpellSchool[];
  /**
   * Skill ids: the class's skills, plus the weapon, armor and magic skills it is proficient
   * in (Basic Rules: "Your class lists which armor skills it is proficient in"), for checks.
   */
  skills: ReadonlySet<string>;
  /** Skill ids with expertise (doubled proficiency). */
  expertise: ReadonlySet<string>;
  saves: AttributeId[];
}

export interface ProficiencyInput {
  cls: CharacterClass;
  subclass: Subclass | null;
  level: number;
  /** Skill ids picked from the class's "plus N of" list. */
  chosenSkills: readonly string[];
  /** Skill ids picked for expertise (Thief at level 1). */
  expertiseSkills: readonly string[];
  /** Race and birthsign modifiers: a racial Block bonus gives Block. */
  modifiers: readonly Modifier[];
}

/** "Blunt Weapon" → "blunt-weapon", "Hand-to-hand" → "hand-to-hand" (skills.json ids). */
export function skillId(name: string): string {
  return name.toLowerCase().replace(/ /g, '-');
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];

export function proficiencies(input: ProficiencyInput): Proficiencies {
  const { cls, level } = input;
  const grants = input.subclass && level >= SUBCLASS_LEVEL ? input.subclass.proficiencyGrants : {};
  const racialBlock = input.modifiers.some(
    (m) => m.type === 'skill' && m.skill === 'Block' && m.value > 0,
  );
  const armor = unique([...cls.armorProficiencies.types, ...(grants.armor ?? [])]);
  const block = cls.armorProficiencies.block || !!grants.block || racialBlock;
  const unarmored = cls.armorProficiencies.unarmored || !!grants.unarmored;
  const weapons = [...cls.weaponProficiencies, ...(grants.weapons ?? [])];
  const schools = unique([...cls.magicSchools, ...(grants.schools ?? [])]);
  return {
    armor,
    block,
    weapons,
    schools,
    skills: new Set([
      ...cls.skillProficiencies.fixed,
      ...input.chosenSkills,
      ...(grants.skills ?? []),
      ...weapons.map((w) => skillId(w.skill)),
      ...armor.map((t) => `${skillId(t)}-armor`),
      ...(unarmored ? ['unarmored'] : []),
      ...(block ? ['block'] : []),
      ...schools.map(skillId),
    ]),
    expertise: new Set([...input.expertiseSkills, ...(grants.expertise ?? [])]),
    saves: unique([...cls.savingThrows, ...(grants.saves ?? [])]),
  };
}
