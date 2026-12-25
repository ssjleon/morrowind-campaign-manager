/**
 * Prepared encounters (models/prepared-encounter.model.ts), pure: the editor's rows, checks,
 * summaries, copies, and what loading one does. Loading itself goes through the existing
 * initiative writes (addEnemySpawns in encounter-actions.ts); the app never tracks rounds or
 * turns.
 */
import {
  LOADED_MAX,
  LoadedEncounter,
  PREPARED_ENEMIES_MAX,
  PREPARED_NAME_MAX,
  PREPARED_NOTES_MAX,
  PREPARED_ROW_MAX,
  PREPARED_ROWS_MAX,
  PreparedEncounterData,
  PreparedEnemy,
} from '../models';
import { BestiaryColor, BestiaryEntry } from './bestiary';
import { spawnNames } from './encounter-actions';

/** One enemy in the editor: '' = no custom name (the usual numbering). */
export interface RowEnemy {
  name: string;
  shown: boolean;
}

/** One editor row: a Bestiary entry and its enemies (the count is `enemies.length`). */
export interface PreparedRow {
  sourceKey: string;
  baseName: string;
  /** The Bestiary colour key, null when unknown (an older encounter, see withColors). */
  color: BestiaryColor | null;
  enemies: RowEnemy[];
}

/** What the editor edits. */
export interface PreparedDraft {
  name: string;
  notes: string;
  rows: PreparedRow[];
}

/** The editor's rows: the enemies grouped by Bestiary entry, in first-appearance order. */
export function toRows(enemies: readonly PreparedEnemy[]): PreparedRow[] {
  const rows = new Map<string, PreparedRow>();
  for (const e of enemies) {
    let row = rows.get(e.sourceKey);
    if (!row) {
      row = { sourceKey: e.sourceKey, baseName: e.baseName, color: e.color ?? null, enemies: [] };
      rows.set(e.sourceKey, row);
    }
    row.enemies.push({ name: e.name ?? '', shown: e.shown });
  }
  return [...rows.values()];
}

/**
 * The saved list from the rows. A custom name is trimmed; empty, or the Bestiary name itself,
 * means no custom name (so numbering never renames it).
 */
export function fromRows(rows: readonly PreparedRow[]): PreparedEnemy[] {
  return rows.flatMap((row) =>
    row.enemies.map((e) => {
      const name = e.name.trim();
      return {
        sourceKey: row.sourceKey,
        baseName: row.baseName,
        color: row.color,
        name: name && name !== row.baseName ? name : null,
        shown: e.shown,
      };
    }),
  );
}

/** The editor's draft of a saved encounter (a new one: empty). */
export function toDraft(data: PreparedEncounterData | null): PreparedDraft {
  return data
    ? { name: data.name, notes: data.notes, rows: toRows(data.enemies) }
    : { name: '', notes: '', rows: [] };
}

/** What Save writes. */
export function fromDraft(draft: PreparedDraft): PreparedEncounterData {
  return { name: draft.name.trim(), notes: draft.notes, enemies: fromRows(draft.rows) };
}

/** Every reason the draft can't be saved (empty = it can). */
export function preparedProblems(draft: PreparedDraft): string[] {
  const problems: string[] = [];
  const name = draft.name.trim();
  if (!name) problems.push('Give the encounter a name.');
  else if (name.length > PREPARED_NAME_MAX) {
    problems.push(`The name can have at most ${PREPARED_NAME_MAX} characters.`);
  }
  if (draft.notes.length > PREPARED_NOTES_MAX) {
    problems.push(`The notes can have at most ${PREPARED_NOTES_MAX} characters.`);
  }
  if (draft.rows.length > PREPARED_ROWS_MAX) {
    problems.push(`At most ${PREPARED_ROWS_MAX} kinds of enemy.`);
  }
  for (const row of draft.rows) {
    if (row.enemies.length < 1 || row.enemies.length > PREPARED_ROW_MAX) {
      problems.push(`${row.baseName}: from 1 to ${PREPARED_ROW_MAX}.`);
    }
    if (row.enemies.some((e) => e.name.trim().length > PREPARED_NAME_MAX)) {
      problems.push(`${row.baseName}: names can have at most ${PREPARED_NAME_MAX} characters.`);
    }
  }
  // Two rows of the same kind (the same race and sex) become one when it is opened again.
  for (const key of new Set(draft.rows.map((r) => r.sourceKey))) {
    const same = draft.rows.filter((r) => r.sourceKey === key);
    const count = same.reduce((sum, r) => sum + r.enemies.length, 0);
    if (same.length > 1 && count > PREPARED_ROW_MAX) {
      problems.push(
        `${same[0].baseName}: at most ${PREPARED_ROW_MAX} of the same race and sex (now ${count}).`,
      );
    }
  }
  const total = draft.rows.reduce((sum, r) => sum + r.enemies.length, 0);
  if (total > PREPARED_ENEMIES_MAX) {
    problems.push(`At most ${PREPARED_ENEMIES_MAX} enemies in one encounter (now ${total}).`);
  }
  return problems;
}

/** A row's enemies resized to `count` (new ones unnamed and hidden; extra ones dropped). */
export function resizeRow(row: PreparedRow, count: number): PreparedRow {
  const enemies = row.enemies.slice(0, count);
  while (enemies.length < count) enemies.push({ name: '', shown: false });
  return { ...row, enemies };
}

/** Adds a Bestiary entry: one more of an existing row, or a new row with one enemy. */
export function addToRows(rows: readonly PreparedRow[], source: BestiaryEntry): PreparedRow[] {
  const at = rows.findIndex((r) => r.sourceKey === source.key);
  if (at !== -1) {
    return rows.map((r, i) => (i === at ? resizeRow(r, r.enemies.length + 1) : r));
  }
  return [
    ...rows,
    {
      sourceKey: source.key,
      baseName: source.name,
      color: source.color,
      enemies: [{ name: '', shown: false }],
    },
  ];
}

/** The row as another Bestiary entry (a race chosen): counts, names and Shown stay. */
export function withSource(row: PreparedRow, source: BestiaryEntry): PreparedRow {
  return { ...row, sourceKey: source.key, baseName: source.name, color: source.color };
}

/**
 * The names the enemies would get if loaded into an empty encounter, per row ("Bandit 1",
 * "Bandit Leader", ...): the editor's preview and placeholders.
 */
export function previewNames(rows: readonly PreparedRow[]): string[][] {
  const enemies = fromRows(rows);
  const { names } = spawnNames([], enemies);
  let i = 0;
  return rows.map((row) => row.enemies.map(() => names[i++]));
}

/**
 * Rows without a colour (an older encounter) get the Bestiary's, once it is loaded (the
 * editor's Save): so an older encounter is coloured from its next save on. Known colours stay.
 */
export function withColors(
  rows: readonly PreparedRow[],
  colorOf: (key: string) => BestiaryColor | null | undefined,
): PreparedRow[] {
  return rows.map((r) => (r.color ? r : { ...r, color: colorOf(r.sourceKey) ?? null }));
}

/** One part of a summary: "3 Cliff Racer", in its Bestiary colour (null: neutral). */
export interface SummaryPart {
  text: string;
  color: BestiaryColor | null;
}

/** The summary's parts, by Bestiary entry, in order (empty: no enemies). */
export function summaryParts(enemies: readonly PreparedEnemy[]): SummaryPart[] {
  return toRows(enemies).map((r) => ({
    text: `${r.enemies.length} ${r.baseName}`,
    color: r.color,
  }));
}

/** "3 Cliff Racer, 1 Ash Ghoul" (by Bestiary entry, in order), or "No enemies". */
export function enemySummary(enemies: readonly PreparedEnemy[]): string {
  const parts = summaryParts(enemies);
  return parts.length ? parts.map((p) => p.text).join(', ') : 'No enemies';
}

/** How many of the enemies start shown to players. */
export function shownCount(enemies: readonly PreparedEnemy[]): number {
  return enemies.filter((e) => e.shown).length;
}

/**
 * A copy to save as a new document (Copy to campaign, Save to library, Duplicate): new
 * objects throughout, so changing one never changes the other.
 */
export function copyOf(data: PreparedEncounterData, name = data.name): PreparedEncounterData {
  return { name, notes: data.notes, enemies: data.enemies.map((e) => ({ ...e })) };
}

/** "Ambush (copy)", cut to fit the name limit. */
export function duplicateName(name: string): string {
  const suffix = ' (copy)';
  return name.slice(0, PREPARED_NAME_MAX - suffix.length).trimEnd() + suffix;
}

/**
 * Each enemy's Bestiary entry, or the problem when one isn't in the Bestiary any more (the
 * data changed): then nothing is loaded.
 */
export function resolveEnemies(
  enemies: readonly PreparedEnemy[],
  /** The Bestiary's entry for a key, a race's too (BestiaryBook.entry). */
  entryOf: (key: string) => BestiaryEntry | null | undefined,
): { sources: BestiaryEntry[] } | { problem: string } {
  const sources = enemies.map((e) => entryOf(e.sourceKey));
  const missing = [...new Set(enemies.filter((_, i) => !sources[i]).map((e) => e.baseName))];
  if (missing.length) return { problem: `Not in the Bestiary any more: ${missing.join(', ')}.` };
  return { sources: sources as BestiaryEntry[] };
}

/** The DM's answer when an encounter is already running. */
export type LoadChoice = 'replace' | 'add' | null;
export type LoadStep = 'end' | 'start' | 'add';

/**
 * What loading does: nothing running → start, then add the enemies; running → Replace ends
 * the current one first (the same cleanup as End), Add brings them in as reinforcements;
 * Cancel (null) does nothing.
 */
export function loadSteps(running: boolean, choice: LoadChoice): LoadStep[] {
  if (!running) return ['start', 'add'];
  if (choice === 'replace') return ['end', 'start', 'add'];
  if (choice === 'add') return ['add'];
  return [];
}

/** The loaded list after a load: a fresh start has only this one; Add appends (last 10). */
export function loadedAfter(
  current: readonly LoadedEncounter[],
  fresh: boolean,
  item: LoadedEncounter,
): LoadedEncounter[] {
  const list = fresh ? [item] : [...current.filter((l) => l.preparedId !== item.preparedId), item];
  return list.slice(-LOADED_MAX);
}
