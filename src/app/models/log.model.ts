/**
 * Journal entries: every roll and every change made on a character sheet.
 *
 * Solo (no campaign): characters/{characterId}/log/{entryId}, only the owner's entries.
 * In a campaign (later): campaigns/{campaignId}/log/{entryId}, every player's entries.
 *
 * Entries are append-only: nobody edits or deletes them (except when the whole character
 * is deleted, see DeletingCharacter).
 */

/** What an entry records. */
export type LogKind =
  | 'roll'
  | 'damage'
  | 'restore'
  | 'cast'
  | 'fortify'
  | 'rest'
  | 'power'
  | 'gold'
  | 'item'
  | 'spell'
  | 'condition'
  | 'initiative'
  /** Level changes ("Manami reached level 8 (...)"). */
  | 'level';

/** One labelled number in a roll's breakdown, e.g. { label: 'Str', value: 3 }. */
export interface RollPart {
  label: string;
  value: number;
}

export interface LogEntry {
  /** The uid of the player who made the entry. */
  authorId: string;
  characterId: string;
  /** The character's name when the entry was made. */
  characterName: string;
  kind: LogKind;
  /** One line, e.g. "Athletics check: 18" or "Took 5 damage (Health 12 → 7)". */
  text: string;
  /** The full breakdown, e.g. "d20 (14) + Str 3 + Prof 2 + Fatigue -1 = 18"; null if none. */
  detail: string | null;
  /** Marks a natural 20 ('critical') or a natural 1 ('autoMiss') on a hit roll. */
  flag: 'critical' | 'autoMiss' | null;
  /** Set by the server; null until the write is confirmed. */
  createdAt: Date | null;
}

/** An entry as the app writes it; the server sets createdAt. */
export type NewLogEntry = Omit<LogEntry, 'createdAt'>;
