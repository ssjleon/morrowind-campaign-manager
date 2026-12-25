/**
 * The party Journal: campaigns/{campaignId}/journal/{entryId}, shared by the DM and the party
 * (each character's own Journal stays at characters/{id}/log, see log.model.ts). Entries are
 * written by people, or events the app posts together with what happened. An event stores
 * facts; the wording is in campaigns/journal.ts.
 */

/** Written by the DM or a player; only the author edits it. */
export interface WrittenEntry {
  type: 'written';
  /** "Only me": the DM's own note. The rules never let players read it, or learn of it. */
  secret: boolean;
  authorId: string;
  /** The character's name when it was written, or DM_AUTHOR. It stays after they leave. */
  authorName: string;
  /** The author's character; null for the DM. */
  characterId: string | null;
  /** '' = no title. */
  title: string;
  text: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** What each event says besides the character. A hidden enemy's `name` is null. */
export interface JournalEventData {
  joined: Record<string, never>;
  /** Left on their own. */
  left: Record<string, never>;
  /** Taken out by the DM. */
  removed: Record<string, never>;
  level: { level: number };
  item: { offerId: string; name: string; quantity: number };
  encounterStarted: Record<string, never>;
  encounterEnded: Record<string, never>;
  defeated: { entryId: string; name: string | null; enemyNo: number };
  /** Two players traded: who, never what (secret items stay secret). */
  trade: { withId: string; withName: string };
}

export type JournalEventKind = keyof JournalEventData;

/** An event before it is stamped: what happened, and to which character (if any). */
export type NewJournalEvent = {
  [K in JournalEventKind]: {
    event: K;
    characterId: string | null;
    characterName: string | null;
    data: JournalEventData[K];
  };
}[JournalEventKind];

/** Posted by the app, once; nobody edits it. */
export type EventEntry = NewJournalEvent & {
  type: 'event';
  secret: false;
  createdAt: Date | null;
};

export type JournalEntry = WrittenEntry | EventEntry;

/** What the author types. */
export interface JournalText {
  title: string;
  text: string;
  secret: boolean;
}

export type JournalFilter = 'all' | 'written' | 'event';

export const DM_AUTHOR = 'DM';
export const JOURNAL_TITLE_MAX = 100;
export const JOURNAL_TEXT_MAX = 10000;
/** Entries loaded at a time. */
export const JOURNAL_PAGE = 20;
