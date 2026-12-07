/**
 * A player character as saved in Firestore (characters/{characterId}).
 *
 * Only the player's choices and current resources are saved. Everything that can be
 * worked out from them (final attribute scores, max health, max magicka, AC,
 * fatigue band...) is computed by the rules engine in src/app/rules/ and never stored.
 * IDs refer to entries in the rules data in public/data/.
 *
 * The inventory is not in this document: it is the subcollection
 * characters/{characterId}/inventory (see inventory.model.ts).
 */
import { AttributeId } from './common';
import { Sex } from './races.model';
import { AttributeRoll, Roll } from './roll.model';

/** An attribute score improvement taken at level 4, 8, 12, 16 or 20. */
export type AttributeScoreImprovement =
  | { level: number; kind: 'single'; attribute: AttributeId } // +2 to one attribute
  | { level: number; kind: 'pair'; attributes: [AttributeId, AttributeId] }; // +1 to two different

/** Current (not maximum) resources: these change during play and must be saved. */
export interface CurrentResources {
  health: number;
  magicka: number;
  fatigue: number;
  /** Hit dice spent on short rests since the last long rest. */
  hitDiceSpent: number;
}

export interface Character {
  /** Firebase Auth uid of the player who owns the character. */
  ownerUid: string;
  /** The campaign the character plays in, if any. */
  campaignId: string | null;
  name: string;

  sex: Sex;
  raceId: string;
  birthsignId: string;
  /** The Warrior's Warwyrd (3d4 keep highest), set once at creation; null for other birthsigns. */
  birthsignRoll: Roll | null;
  classId: string;
  /** Picked at level 3; null before that, and always null for Bards. */
  subclassId: string | null;
  /** Bard only: names of the tales picked at levels 3, 6, 9, 11, 14, 17 and 19. */
  bardTales: string[];

  level: number;
  /** Scores as rolled (4d6 drop lowest), before race, birthsign, class and ASI bonuses. */
  baseAttributes: Record<AttributeId, AttributeRoll>;
  attributeScoreImprovements: AttributeScoreImprovement[];
  /**
   * One hit die roll per level after 1: index 0 is level 2, index 1 is level 3, and so on.
   * The die value only; the rules engine adds the Endurance mod. Level 1 health is not
   * rolled (hit die maximum + Endurance mod + Strength mod), so it has no entry here.
   */
  healthRolls: Roll[];
  /** Skill ids picked from the class's "plus N of" list. */
  chosenSkillProficiencies: string[];

  knownSpellIds: string[];
  knownShoutIds: string[];

  gold: number;
  resources: CurrentResources;
}

/** A Firestore document together with its document id. */
export type WithId<T> = T & { id: string };
