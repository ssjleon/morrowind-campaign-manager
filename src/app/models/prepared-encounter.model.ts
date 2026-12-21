/**
 * Prepared encounters: encounters the DM sets up in advance and loads at the table. Only the
 * DM reads or writes them (players never see a prepared encounter, its notes or its enemies).
 *
 * - campaigns/{campaignId}/prepared/{id}: the campaign's own list.
 * - users/{uid}/encounters/{id}: the DM's personal library, not tied to a campaign.
 * - campaigns/{campaignId}/encounterDm/current (LoadedEncounters): which prepared encounters
 *   were loaded into the running encounter, so the DM screen shows their names and notes.
 *   DM only (encounter/current is read by members, so it can't go there). Since part 5 it
 *   also keeps the DM's recent enemy rolls (`rolls`).
 *
 * No initiative numbers are stored: every load rolls them (d20 + Agility mod), exactly like
 * "Add enemies". Copies (Copy to campaign, Save to library, Duplicate) are new documents.
 */
import type { BestiaryColor } from '../campaigns/bestiary';
import type { DmRoll } from './initiative.model';

/** One enemy of a prepared encounter. */
export interface PreparedEnemy {
  /** Bestiary key ('creature:<id>', 'npc:<templateId>:<rank>', 'named:<id>'). */
  sourceKey: string;
  /** The Bestiary name when it was saved ("Cliff Racer"), for summaries without creatures.json. */
  baseName: string;
  /**
   * The Bestiary colour key when it was saved ("beasts", "mage"), for coloured summaries
   * without creatures.json. Null when unknown: older documents don't have the field (read as
   * null, shown without colour) until the editor saves them again.
   */
  color: BestiaryColor | null;
  /** A custom name ("Bandit Leader"), or null for the usual numbering ("Bandit 2"). */
  name: string | null;
  /** Shown to players when loaded (false = hidden, the default). */
  shown: boolean;
}

/** A prepared encounter as saved (the same shape in a campaign and in the library). */
export interface PreparedEncounter {
  /** 1-60 characters, e.g. "Ambush at the Foyada". */
  name: string;
  /** DM notes: tactics, loot, terrain (at most 5000 characters). */
  notes: string;
  /** One item per enemy (at most 50), grouped into rows by sourceKey in the editor. */
  enemies: PreparedEnemy[];
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** What the editor saves (timestamps are the server's). */
export type PreparedEncounterData = Omit<PreparedEncounter, 'createdAt' | 'updatedAt'>;

/** A prepared encounter loaded into the running one. */
export interface LoadedEncounter {
  preparedId: string;
  name: string;
}

/** campaigns/{id}/encounterDm/current. */
export interface LoadedEncounters {
  loaded: LoadedEncounter[];
  /** The DM's recent enemy rolls in this encounter, newest first (part 5; may be missing). */
  rolls: DmRoll[];
  updatedAt: Date | null;
}

export const PREPARED_NAME_MAX = 60;
export const PREPARED_NOTES_MAX = 5000;
/** Enemies in one prepared encounter (also checked by the rules). */
export const PREPARED_ENEMIES_MAX = 50;
/** Rows (kinds of enemy) in one prepared encounter. */
export const PREPARED_ROWS_MAX = 20;
/** Enemies in one row. */
export const PREPARED_ROW_MAX = 20;
/** Prepared encounters listed as loaded at once (also checked by the rules). */
export const LOADED_MAX = 10;
