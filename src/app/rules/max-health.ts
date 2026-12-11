import { HitDie } from '../models';
import { startingHealth } from './health';

/** Health one level after 1 adds: its hit die roll + Endurance mod, never less than 1. */
export function levelHealth(roll: number, endMod: number): number {
  return Math.max(1, roll + endMod);
}

/**
 * Max health at the character's level (Basic Rules, Health): level 1 health (hit die maximum
 * + End + Str mods at level 1), then each later level's hit die roll + the Endurance mod the
 * character had AT THAT LEVEL (every level adds to the total; an Endurance increase taken at
 * level 4 raises levels 4 and up only). A level never adds less than 1.
 * `endModByLevel[0]` is level 1's End mod, `endModByLevel[i]` level i + 1's, which goes with
 * `healthRolls[i - 1]`.
 */
export function maxHealth(
  hitDie: HitDie,
  endModByLevel: readonly number[],
  strMod: number,
  healthRolls: readonly number[],
): number {
  return healthByLevel(hitDie, endModByLevel, strMod, healthRolls).reduce((a, b) => a + b, 0);
}

/** What each level adds to max health (index 0 = level 1), as maxHealth() adds them up. */
export function healthByLevel(
  hitDie: HitDie,
  endModByLevel: readonly number[],
  strMod: number,
  healthRolls: readonly number[],
): number[] {
  const endAt = (i: number) => endModByLevel[Math.min(i, endModByLevel.length - 1)] ?? 0;
  return [
    startingHealth(hitDie, endAt(0), strMod),
    ...healthRolls.map((roll, i) => levelHealth(roll, endAt(i + 1))),
  ];
}
