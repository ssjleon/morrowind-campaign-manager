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
import { FeatureModifier, WithFeatureEffect } from './feature-effect.model';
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
  /** Race id: only this race can choose it (Tongue and Graybeard: Nord). */
  requiresRace?: string;
  description: string;
  grants: string;
  /** The same grants as `grants`, structured; they apply from level 3 (when picked). */
  proficiencyGrants: ProficiencyGrants;
  features: ClassFeature[];
}

/**
 * A choice a feature asks for when it is gained (levels 2-20; level 1 choices are
 * `levelOneChoice`). `id` is the key in a level history entry's `choices`
 * (LevelEntry.choices, character.model.ts), which holds the picked values.
 */
export type FeatureChoice =
  /**
   * Expertise in `count` skills (skill ids): any skill the character is proficient in at that
   * level ('proficient'), or one of a fixed list.
   */
  | { id: string; kind: 'expertise'; count: number; options: 'proficient' | string[] }
  /**
   * `count` magic schools: 'any' school, or 'notProficient' (schools the character isn't
   * proficient in). `effect`: 'expertise' (Arcane Devotion's devoted schools) or 'learned'
   * (the Bard's Learned: Novice and Apprentice spells can be learned there).
   */
  | {
      id: string;
      kind: 'school';
      count: number;
      options: 'any' | 'notProficient';
      effect: 'expertise' | 'learned';
    }
  /**
   * Mage School Focus: one of the class's schools, +1 to hit and Spell Save DC. School Focus
   * (2) picks a second school or the same one again (raised to +2).
   */
  | { id: string; kind: 'schoolFocus' }
  /** Wizard Spell Mastery: one known Apprentice and one known Journeyman spell (spell ids). */
  | { id: string; kind: 'spellMastery' }
  /** `count` shouts (shout ids) from the list (its own shouts plus the 'Both' ones). */
  | { id: string; kind: 'shout'; count: number; list: 'Tongue' | 'Graybeard' };

/** A class or specialty feature, with the structured data the rules engine reads. */
export interface ClassFeature extends LevelFeature, WithFeatureEffect {
  /** What the player picks when the feature is gained. */
  choices?: FeatureChoice[];
  /**
   * The text says "choose" / "your choice", but about something decided in play (a damage
   * type, targets...), not at level up. Lets classes-data.spec.ts tell them apart.
   */
  inPlayChoice?: true;
  /** A shout learned automatically (Call of Valor, Bend Will). */
  grantsShout?: string;
  /** Wizard Arcane Devotion: base magicka + this × level (part of the base pool). */
  magickaPerLevel?: number;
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

/** A Bard tale, picked at level 3, 6, 9, 11, 14, 17 or 19 instead of a subclass. */
export interface BardTale extends NamedText, WithFeatureEffect {
  /** The earliest level it can be picked at. */
  level: number;
  /** Proficiencies it gives (Loremaster: expertise in Lore; Pilgrim: Road-Hardened). */
  grants?: ProficiencyGrants;
  /** See ClassFeature.inPlayChoice. */
  inPlayChoice?: true;
}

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
  /** Hit, damage and off-hand effects of the style (Marksman, Duelist, Two-Handed, Twin Blades). */
  modifiers?: FeatureModifier[];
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
  features: ClassFeature[];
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
