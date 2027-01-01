/**
 * A campaign's encounter and its initiative ORDER (campaigns part 3). It is the turn order
 * only: the app never tracks rounds, turns or whose turn it is (CLAUDE.md, permanent).
 *
 * - campaigns/{campaignId}/encounter/current (Encounter): exists while an encounter runs.
 *   One fixed id, so a campaign has at most one. The DM creates it (Start) and deletes it
 *   (End), and raises its enemy counter when adding enemies.
 * - campaigns/{campaignId}/initiative/{entryId} (InitiativeEntry): the public order, read by
 *   the DM and the campaign's members. A character's entry id is the character id.
 * - campaigns/{campaignId}/enemies/{entryId} (EnemyDetails): a DM-only document per enemy
 *   entry (same id) with its real name and Bestiary source. Players can't read it, so a
 *   hidden enemy's name never reaches them. Since part 5 it also holds the real Health,
 *   the state and the conditions; the public entry only mirrors what players may see: a
 *   whole-percent bar, the state, and (only while revealed) the conditions and colour.
 * - campaigns/{campaignId}/encounterDm/current (LoadedEncounters): DM only, the prepared
 *   encounters loaded and the DM's recent rolls.
 *
 * Enemies added before part 5 have none of the Health fields: missing means full Health (the
 * Bestiary's), alive, no conditions, a full bar. The first change writes all of them.
 */
import type { AddedCondition } from './character.model';

/** Alive, or at 0 Health kept in the order as unconscious or dead (the DM's choice). */
export type EnemyState = 'alive' | 'unconscious' | 'dead';

/** A condition on an enemy: like a character's, the source and duration are labels only. */
export type EnemyCondition = AddedCondition;

export interface Encounter {
  startedAt: Date | null;
  updatedAt: Date | null;
  /**
   * The highest enemy number used in this encounter (0 at the start; DM write only, never
   * lower). New enemies get the numbers after it, so a removed enemy's number is never
   * given again ("Enemy 3" removed: the next one is "Enemy 4").
   */
  lastEnemyNo: number;
}

/** A party member's place in the order. */
export interface CharacterInitiativeEntry {
  kind: 'character';
  /** Equal to the document id. */
  characterId: string;
  ownerId: string;
  /** The character's name (the DM may edit it). */
  name: string;
  /** The initiative result (d20 + Agility mod), rolled in the app or at the table. */
  value: number;
  /** Position in the order: the list sorts by this, not by `value`, so drags stick. */
  order: number;
  /**
   * The DM typed or edited the number: the player can't replace or remove it from the
   * sheet until the DM removes the entry.
   */
  dmSet: boolean;
  updatedAt: Date | null;
}

/** An enemy's place in the order, as everyone in the campaign sees it. */
export interface EnemyInitiativeEntry {
  kind: 'enemy';
  /** The real name while revealed; null while hidden (players see "Enemy 2"). */
  name: string | null;
  /** Fixed when added, never reused in the encounter: "Enemy 3". */
  enemyNo: number;
  value: number;
  order: number;
  /**
   * Part 5 (missing on older entries: full, alive). The share of Health left, a whole
   * percent 0-100 (rounded up, so 0 only at 0 Health); the rules check it against the
   * DM-only details. Never the real numbers.
   */
  bar?: number;
  state?: EnemyState;
  /** The conditions, only while revealed ([] while hidden). */
  conditions?: EnemyCondition[];
  /** The Bestiary colour key (campaigns/bestiary.ts), only while revealed (null while hidden). */
  color?: string | null;
  /**
   * At 0 fatigue, also while hidden (missing = no): all players learn about its fatigue. Dead and
   * Unconscious are shown instead of it. Written only by a magicka or fatigue change.
   */
  collapsed?: boolean;
  updatedAt: Date | null;
}

/**
 * A player's summon or companion, right after its owner. The player's app writes it (its id is
 * `<characterId>~<the effect's id>`); the DM only moves or removes it. Everyone sees the name
 * and the bar, never the real Health.
 */
export interface CreatureInitiativeEntry {
  kind: 'creature';
  characterId: string;
  ownerId: string;
  /** "Scamp". */
  creature: string;
  /** "Scamp (Manami)": longer than other names may be, never cut (the rules allow it). */
  name: string;
  /** The share of Health left, a whole percent 0-100. */
  bar: number;
  /** The Bestiary colour key. */
  color: string | null;
  /** At 0 fatigue (missing = no). */
  collapsed?: boolean;
  /** The owner's number. */
  value: number;
  order: number;
  updatedAt: Date | null;
}

export type InitiativeEntry =
  CharacterInitiativeEntry | EnemyInitiativeEntry | CreatureInitiativeEntry;

/** A creature entry as the player's app writes it. */
export type CreatureEntryWrite = Omit<CreatureInitiativeEntry, 'kind' | 'updatedAt'> & {
  id: string;
};

/** What a player's app changes about its creatures in the order. */
export interface CreatureWrites {
  add: CreatureEntryWrite[];
  /** A new bar and, when it changed, the Collapsed mark. */
  bars: { id: string; bar: number; collapsed?: boolean }[];
  remove: string[];
}

/** The DM-only details of an enemy entry. */
export interface EnemyDetails {
  /** The name the DM sees, e.g. "Cliff Racer 2". */
  name: string;
  /** The Bestiary name it was numbered from, e.g. "Cliff Racer". */
  baseName: string;
  /** Bestiary key (`bestiary.ts`): 'creature:<id>', 'npc:<templateId>:<rank>', 'named:<id>'. */
  sourceKey: string;
  /** Agility mod, for re-rolls. */
  initiativeMod: number;
  /** Rolls initiative with advantage (Feral Instinct). */
  advantage: boolean;
  /** Part 5 (all four missing on older documents: the Bestiary's Health, alive, none). */
  health?: number;
  /** The Bestiary's Health, set when added; never changed. */
  maxHealth?: number;
  /** 'alive' exactly when health > 0. */
  state?: EnemyState;
  conditions?: EnemyCondition[];
  /** Spent since it was full (missing = none). The maximums are the stat block's. */
  magickaSpent?: number;
  fatigueSpent?: number;
  updatedAt: Date | null;
}

/** The Health part of an enemy, always complete (enemyHealthOf fills in older documents). */
export interface EnemyHealth {
  health: number;
  maxHealth: number;
  state: EnemyState;
  conditions: EnemyCondition[];
}

/** What the public entry mirrors of it. */
export interface EnemyPublic {
  bar: number;
  state: EnemyState;
  conditions: EnemyCondition[];
  color: string | null;
}

/** Valid initiative numbers (also checked by the rules). */
export const INITIATIVE_MIN = -20;
export const INITIATIVE_MAX = 99;

/** A character entry as written: the player's own roll (dmSet false) or the DM's number. */
export interface CharacterEntryWrite {
  characterId: string;
  ownerId: string;
  name: string;
  value: number;
  order: number;
  dmSet: boolean;
}

/** A new enemy as written: its public entry and its DM-only details (same id). */
export interface NewEnemy {
  id: string;
  entry: { name: string | null; enemyNo: number; value: number; order: number } & EnemyPublic;
  details: Omit<EnemyDetails, 'updatedAt'> & EnemyHealth;
}

/** One of the DM's recent rolls on the DM screen (encounterDm/current `rolls`). */
export interface DmRoll {
  /** "Kagouti 2: Bite (attack)". */
  title: string;
  /** "d20 (14) + 5 = 19: hit". */
  text: string;
  /** Milliseconds since 1970, from the DM's clock. */
  at: number;
}

/** The most rolls kept (newest first). */
export const DM_ROLLS_KEPT = 30;

/** A change to an existing entry, written in one batch with others. */
export interface EntryChange {
  id: string;
  /** Public fields to change. */
  entry?: Partial<{ value: number; order: number; name: string | null; dmSet: boolean }>;
  /** DM-only fields of an enemy to change. */
  details?: Partial<{ name: string }>;
}
