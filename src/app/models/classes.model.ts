/** public/data/classes.json: classes, subclasses, caster tracks and shouts. */
import {
  ArmorType,
  AttributeId,
  HitDie,
  LevelFeature,
  NamedText,
  SourcedFile,
  Specialization,
  SpellLevel,
  SpellSchool,
} from './common';
import { WeaponSkill } from './weapons.model';

export type CasterTrackName = 'Full' | 'Half' | 'Minor';

export interface CasterTracks {
  levels: SpellLevel[];
  note: string;
  /**
   * For each track, the class level at which each spell level (same order as `levels`)
   * can first be learned. null means the track never reaches that spell level.
   */
  tracks: Record<CasterTrackName, (number | null)[]>;
}

export interface Subclass {
  id: string;
  name: string;
  description: string;
  grants: string;
  /** The same grants as `grants`, structured; they apply from level 3 (when picked). */
  proficiencyGrants: ProficiencyGrants;
  features: LevelFeature[];
}

/**
 * What a subclass adds to the class's proficiencies. Skill ids for `skills` and
 * `expertise` (skills.json); choices (Wizard: two schools of your choice) are not listed.
 */
export interface ProficiencyGrants {
  armor?: ArmorType[];
  unarmored?: boolean;
  block?: boolean;
  weapons?: WeaponProficiency[];
  schools?: SpellSchool[];
  /** The caster track for `schools` (the grants text's "(Minor caster track)"). */
  schoolTrack?: CasterTrackName;
  skills?: string[];
  expertise?: string[];
  saves?: AttributeId[];
}

/** Which armor the class can wear (besides none), and whether it can use shields (Block). */
export interface ArmorProficiencies {
  types: ArmorType[];
  /** Proficient in the Unarmored skill ("Unarmored only"); anyone may go unarmored. */
  unarmored: boolean;
  /** Block: shields of a type in `types`. */
  block: boolean;
}

/** A Bard tale: [name, earliest level it can be picked, rules text]. */
export type BardTale = [name: string, level: number, text: string];

/** The class's skill proficiencies, as skill ids (Skill.id, e.g. "light-armor"). */
export interface SkillProficiencies {
  /** Always proficient. */
  fixed: string[];
  /** How many the player picks from `options` at character creation. */
  choose: number;
  options: string[];
}

/** A weapon skill the class is proficient in, possibly only for some of its weapons. */
export interface WeaponProficiency {
  skill: WeaponSkill | 'Hand-to-hand';
  /** Monk: one-handed Blunt Weapons; Barbarian and Monk: thrown Marksman weapons. */
  only?: 'oneHanded' | 'thrown';
}

/** A Fighting Style option. `acBonus` is set for the styles that change AC. */
export interface FightingStyle extends NamedText {
  acBonus?: { value: number; when: 'shield' | 'lightOrNoArmor' };
}

/** A choice a class makes at level 1, besides skills. */
export type LevelOneChoice =
  /** Warrior and Archer: pick one style. */
  | { kind: 'fightingStyle'; options: FightingStyle[] }
  /** Thief: expertise in `count` of the skills the character is proficient in. */
  | { kind: 'expertise'; count: number };

/**
 * A class feature that sets AC while no armor is worn: 10 + Speed mod + this attribute's mod
 * (Barbarian Hide of the Wild: Endurance, shield allowed; Monk Unarmored Defense: Agility,
 * no shield).
 */
export interface UnarmoredDefense {
  attribute: AttributeId;
  shieldAllowed: boolean;
}

export interface CharacterClass {
  id: string;
  name: string;
  description: string;
  specialization: Specialization;
  hitDie: HitDie;
  favoredAttributes: AttributeId[];
  /** Proficiencies, as rulebook text. */
  proficiencies: { armor: string; weapons: string; magic: string; skills: string };
  /** The same skill proficiencies as `proficiencies.skills`, structured. */
  skillProficiencies: SkillProficiencies;
  /** The same weapon proficiencies as `proficiencies.weapons`, structured. */
  weaponProficiencies: WeaponProficiency[];
  /** The same armor proficiencies as `proficiencies.armor`, structured. */
  armorProficiencies: ArmorProficiencies;
  /** Schools the class is proficient in; empty for classes with Novice spells only. */
  magicSchools: SpellSchool[];
  /** Saving throw proficiencies: both favored attributes (Classes, "How classes work"). */
  savingThrows: AttributeId[];
  levelOneChoice?: LevelOneChoice;
  unarmoredDefense?: UnarmoredDefense;
  /** null for classes that only get Novice spells without proficiency. */
  casterTrack: CasterTrackName | null;
  features: LevelFeature[];
  subclassTitle: string;
  subclasses: Subclass[];
  /** Only the Bard: explains tales, which replace subclasses. */
  talesIntro?: string;
  tales?: BardTale[];
}

export interface ShoutRule {
  title: string;
  text: string;
}

export interface Shout {
  id: string;
  name: string;
  /** The three dragon words. */
  words: string;
  category: 'Damage' | 'Utility';
  availableTo: 'Both' | 'Tongue' | 'Graybeard';
  /** The saving throw attribute, or "—" when there is none. */
  save: string;
  effects: { oneWord: string; twoWords: string; threeWords: string };
  note: string | null;
}

export interface ClassesData extends SourcedFile {
  casterTracks: CasterTracks;
  favoredAttributesRule: string;
  classes: CharacterClass[];
  shoutRules: ShoutRule[];
  shouts: Shout[];
}
