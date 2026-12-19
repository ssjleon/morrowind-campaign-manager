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
 *   hidden enemy's name never reaches them.
 */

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
  updatedAt: Date | null;
}

export type InitiativeEntry = CharacterInitiativeEntry | EnemyInitiativeEntry;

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
  updatedAt: Date | null;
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
  entry: { name: string | null; enemyNo: number; value: number; order: number };
  details: Omit<EnemyDetails, 'updatedAt'>;
}

/** A change to an existing entry, written in one batch with others. */
export interface EntryChange {
  id: string;
  /** Public fields to change. */
  entry?: Partial<{ value: number; order: number; name: string | null; dmSet: boolean }>;
  /** DM-only fields of an enemy to change. */
  details?: Partial<{ name: string }>;
}
