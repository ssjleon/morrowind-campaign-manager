/**
 * Lockpicks and probes (Armory, "Thieves' Tools"): a Security check + the tool's bonus against
 * the lock's or the trap's DC. Every try uses 1 use of the tool; Light Fingers (Thief 1) only
 * loses it on a failure. Pure.
 */
import { InventoryItem, InventoryItemChange, SpellLevel, WithId } from '../models';
import type { CatalogEntry } from './catalog';
import { spendToolUse } from './durability';

export const LEVELS_OF_TRAPS: readonly SpellLevel[] = [
  'Novice',
  'Apprentice',
  'Journeyman',
  'Expert',
  'Master',
];

export type ThiefJob = 'lock' | 'trap';

export const MAX_LOCK_LEVEL = 100;

/** A trap failed by this much or more goes off. */
export const TRAP_GOES_OFF = 5;

/** The feature that keeps the use on a success and makes it a bonus action. */
export const LIGHT_FINGERS = 'feature:light-fingers';

/** What the tool is for: lockpicks open locks, probes disarm traps; null for anything else. */
export function thiefJob(entry: CatalogEntry | undefined): ThiefJob | null {
  if (!entry?.pick) return null;
  return entry.slot === 'probe' ? 'trap' : 'lock';
}

/** A lock's level (1-100) gives its DC: 5 + level ÷ 5, rounded down. */
export function lockDC(level: number): number {
  return 5 + Math.floor(level / 5);
}

/** The DC of a trap by its spell's level: Novice 10 ... Master 18. */
export function trapDC(level: SpellLevel): number {
  return 10 + 2 * LEVELS_OF_TRAPS.indexOf(level);
}

/** The DC typed in the dialog, or why it can't be used. Empty numbers count as missing. */
export type DCSource =
  | { from: 'none' }
  | { from: 'typed'; dc: number }
  | { from: 'lock'; level: number }
  | { from: 'trap'; level: SpellLevel };

export function dcOfSource(source: DCSource): { dc: number | null } | { problem: string } {
  const whole = (n: number, min: number, max: number) =>
    Number.isInteger(n) && n >= min && n <= max;
  switch (source.from) {
    case 'none':
      return { dc: null };
    case 'typed':
      return whole(source.dc, 1, 40) ? { dc: source.dc } : { problem: 'Enter a DC from 1 to 40' };
    case 'lock':
      return whole(source.level, 1, MAX_LOCK_LEVEL)
        ? { dc: lockDC(source.level) }
        : { problem: `Enter the lock's level, 1 to ${MAX_LOCK_LEVEL}` };
    case 'trap':
      return { dc: trapDC(source.level) };
  }
}

export interface ThiefOutcome {
  /** null: no DC was given, the DM says. */
  success: boolean | null;
  /** A trap failed by 5 or more goes off on the character. */
  goesOff: boolean;
}

export function thiefOutcome(job: ThiefJob, total: number, dc: number | null): ThiefOutcome {
  if (dc === null) return { success: null, goesOff: false };
  return { success: total >= dc, goesOff: job === 'trap' && total <= dc - TRAP_GOES_OFF };
}

/** One use off the tool (it breaks at its last one), or nothing when Light Fingers keeps it. */
export function spendPick(
  entry: CatalogEntry,
  doc: WithId<InventoryItem>,
  keeps: boolean,
): { update: { id: string; change: InventoryItemChange }[]; remove: string[]; text: string } {
  const max = entry.pick!.uses;
  if (keeps) return { update: [], remove: [], text: 'no use spent, Light Fingers' };
  const { left, update, remove } = spendToolUse(doc, max);
  const text = left > 0 ? `${left} of ${max} uses left` : `the ${entry.name} breaks`;
  return { update, remove, text };
}
