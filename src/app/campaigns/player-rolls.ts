/**
 * The DM's "Player rolls": the characters' own Journals (characters/{id}/log) as one list,
 * newest first. Pure. Every Journal is read one entry further than what is shown, so the newest
 * `max` of all of them together are always complete and "Load older" can't skip any.
 */
import { LogEntry, LogKind, WithId } from '../models';

/** What "Rolls only" shows: every d20, damage, healing and custom roll, and initiative. */
export const ROLL_KINDS: readonly LogKind[] = ['roll', 'initiative'];

export interface MergedLogs {
  entries: WithId<LogEntry>[];
  /** There are older entries than the ones shown. */
  hasMore: boolean;
}

export function mergeLogs(
  lists: readonly (readonly WithId<LogEntry>[])[],
  max: number,
): MergedLogs {
  const time = (e: LogEntry) => e.createdAt?.getTime() ?? Infinity;
  const all = lists.flat().sort((a, b) => time(b) - time(a) || a.id.localeCompare(b.id));
  return { entries: all.slice(0, max), hasMore: all.length > max };
}
