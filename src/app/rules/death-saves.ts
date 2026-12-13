/**
 * Death saving throws (Basic Rules, "Dropping to 0 Health"): a plain d20 at the start of each
 * turn at 0 Health. Pure. The player rolls or ticks; three of either ends it, and nothing is
 * ever locked.
 */
import type { DeathSaves } from '../models';

export const DEATH_SAVES_NEEDED = 3;

/** The Basic Rules' instant death, left to the DM: the sheet only warns. */
export const MASSIVE_DAMAGE =
  'Massive damage: by the Basic Rules this is instant death — the DM decides';

export function noDeathSaves(): DeathSaves {
  return { successes: 0, failures: 0, massive: false };
}

export function hasDeathSaves(saves: DeathSaves): boolean {
  return saves.successes > 0 || saves.failures > 0 || saves.massive;
}

export type DeathSaveStatus = 'dying' | 'stable' | 'dead';

/** Three failures win when both rows are full (ticked by hand). */
export function deathSaveStatus(saves: DeathSaves): DeathSaveStatus {
  if (saves.failures >= DEATH_SAVES_NEEDED) return 'dead';
  return saves.successes >= DEATH_SAVES_NEEDED ? 'stable' : 'dying';
}

function atMost(n: number): number {
  return Math.min(DEATH_SAVES_NEEDED, n);
}

/**
 * Damage at 0 Health: one failure, two on a critical hit. A stable character is dying again:
 * the successes go (our reading, the book doesn't say).
 */
export function failDeathSave(saves: DeathSaves, critical = false): DeathSaves {
  return {
    ...saves,
    successes: deathSaveStatus(saves) === 'stable' ? 0 : saves.successes,
    failures: atMost(saves.failures + (critical ? 2 : 1)),
  };
}

export type DeathSaveResult = 'revived' | 'success' | 'failure' | 'twoFailures';

/** 10+ a success, 9 or less a failure, 1 two failures, 20 back with 1 Health (saves reset). */
export function rollDeathSave(
  saves: DeathSaves,
  d20: number,
): { result: DeathSaveResult; saves: DeathSaves } {
  if (d20 === 20) return { result: 'revived', saves: noDeathSaves() };
  if (d20 >= 10) {
    return { result: 'success', saves: { ...saves, successes: atMost(saves.successes + 1) } };
  }
  const count = d20 === 1 ? 2 : 1;
  return {
    result: d20 === 1 ? 'twoFailures' : 'failure',
    saves: { ...saves, failures: atMost(saves.failures + count) },
  };
}

/** Whether a hit from above 0 Health leaves at least the maximum Health over. */
export function isMassiveDamage(damage: number, health: number, maxHealth: number): boolean {
  return health > 0 && damage - health >= maxHealth;
}
