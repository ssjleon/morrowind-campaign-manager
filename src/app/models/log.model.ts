/**
 * Journal entries: every roll and every change made on a character sheet.
 *
 * Each character's journal: characters/{characterId}/log/{entryId}, only the owner's
 * entries, also while the character is in a campaign. The shared campaign journal
 * (campaigns/{campaignId}/log) comes in a later part (CLAUDE.md, TODO campaign rules).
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
  | 'level'
  /** Joining, leaving and being removed from campaigns ("Manami joined The Red Year"). */
  | 'campaign';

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

/** What a player action writes to the journal: the entry without who wrote it. */
export type LogLine = Pick<NewLogEntry, 'kind' | 'text' | 'detail' | 'flag'>;

/**
 * How a check that was rolled turned out (enchanting, brewing, repairing, reading a scroll): a
 * 'roll' entry, so the DM's "Rolls only" list shows the result next to the d20 itself.
 */
export function checkLine(text: string, detail: string | null = null): LogLine {
  return { kind: 'roll', text, detail, flag: null };
}

/** The character fields that decide where its entries go. */
export interface ChannelOwner {
  id: string;
  campaignId: string | null;
}

/**
 * Where a character's log lives: its own journal, in a campaign too. The party's shared Journal
 * is separate (journal.model.ts).
 */
export function logCollectionPath(character: ChannelOwner): [string, ...string[]] {
  return ['characters', character.id, 'log'];
}

/** The longest text and detail the Firestore rules accept. */
export const LOG_TEXT_MAX = 300;
export const LOG_DETAIL_MAX = 500;

/**
 * A journal entry as a batch writes it (CharacterBackend's `log` argument): where it goes,
 * and the line with its author and character, clipped to what the rules accept.
 */
export function journalWrite(
  character: ChannelOwner & { name: string },
  line: LogLine,
  authorId: string,
): { path: [string, ...string[]]; entry: NewLogEntry } {
  return {
    path: logCollectionPath(character),
    entry: {
      ...line,
      text: line.text.slice(0, LOG_TEXT_MAX),
      detail: line.detail?.slice(0, LOG_DETAIL_MAX) ?? null,
      authorId,
      characterId: character.id,
      characterName: character.name,
    },
  };
}
