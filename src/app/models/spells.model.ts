/** public/data/spells.json: the Spellbook. */
import { AttributeId, SourcedFile, SpellLevel, SpellSchool } from './common';

export interface SpellSchoolInfo {
  name: SpellSchool;
  /** The attribute used for hit rolls and save DCs with this school. */
  attribute: AttributeId;
}

export interface StartingSpell {
  /** Spell display name. */
  spell: string;
  school: SpellSchool;
  /** Matches Spell.id. */
  id: string;
}

/**
 * What a spell's damage hits. Elements and `health` / `magic` lower Health; `fatigue` and
 * `magicka` lower those pools; the attribute kinds lower `attribute` (Damage = until restored,
 * Drain = for the spell's duration).
 */
export type SpellDamageType =
  | 'fire'
  | 'frost'
  | 'shock'
  | 'poison'
  | 'health'
  | 'magic'
  | 'fatigue'
  | 'magicka'
  | 'damageAttribute'
  | 'drainAttribute';

/** One damage roll of a spell, taken from its description. */
export interface SpellDamage {
  /** Dice expression as written, e.g. "2d8" or "1d4-1". */
  dice: string;
  type: SpellDamageType;
  /** Only for the attribute damage types. */
  attribute?: AttributeId;
  /** e.g. "1d4-1 points (minimum 1)". */
  minimum?: number;
  /** hit: after a successful hit roll; failedSave: when the target fails its save; auto: no roll. */
  when: 'hit' | 'failedSave' | 'auto';
  /** A successful save still takes half. */
  halfOnSave: boolean;
  /** Which part of the spell, when it has several, e.g. "second round". */
  note?: string;
}

export interface Spell {
  id: string;
  name: string;
  school: SpellSchool;
  /** Spells come in groups of related effects, e.g. several strengths of one effect. */
  group: string;
  groupDescription: string;
  level: SpellLevel;
  /** Magicka cost. */
  magicka: number;
  castTime: '1 action' | '1 bonus action' | '1 reaction';
  price: number;
  description: string;
  /** `level` as a number, 1 (Novice) to 5 (Master), for sorting and comparing. */
  levelRank: number;
  startingSpell: boolean;
  /** The spell makes a hit roll (a spell attack); null when it doesn't. */
  attack: 'melee' | 'ranged' | null;
  /** The attribute the target saves with against the caster's Spell Save DC. */
  save: AttributeId | null;
  /** Damage rolls; empty for spells that do no damage. */
  damage: SpellDamage[];
  /** A fixed duration in rounds (turns); null for none, instant or rolled durations. */
  durationTurns: number | null;
  /**
   * The spell's main strength, for scaling an enchantment down: dice ("3d6", the first
   * damage roll for damage spells) or a fixed amount (Feather 20 points, +2 AC); null when
   * there is nothing to scale.
   */
  magnitude: SpellMagnitude | null;
  /** How long it lasts in combat, fixed or rolled; null for instant or open-ended effects. */
  effectDuration: SpellDuration | null;
  /** Who it is cast on. */
  target: SpellTarget;
  /**
   * Can be a Constant enchantment (Armory): cast on yourself and lasting a duration
   * (Fortify, Resist, elemental shields, Night-Eye, Water Breathing, Feather...); not
   * healing, summoning, bound items, Invisibility or other one-off effects.
   */
  constant: boolean;
}

export type SpellMagnitude = { dice: string } | { amount: number };
export type SpellDuration = { rounds: number } | { dice: string };
export type SpellTarget = 'self' | 'self-or-other' | 'other' | 'area';

export interface SpellsData extends SourcedFile {
  levels: SpellLevel[];
  schools: SpellSchoolInfo[];
  rules: { hitRoll: string; spellSaveDC: string };
  startingSpells: StartingSpell[];
  spells: Spell[];
}
