import { HitDie } from '../models';
import { startingHealth } from './health';

/** Health one level after 1 adds: its hit die roll + Endurance mod, never less than 1. */
export function levelHealth(roll: number, endMod: number): number {
  return Math.max(1, roll + endMod);
}

/**
 * Max health at the character's level: level 1 health (hit die maximum + End + Str mods),
 * then each later level's hit die roll + Endurance mod (Basic Rules, Health). A level
 * never adds less than 1.
 */
export function maxHealth(
  hitDie: HitDie,
  endMod: number,
  strMod: number,
  healthRolls: readonly number[],
): number {
  return healthRolls.reduce(
    (total, roll) => total + levelHealth(roll, endMod),
    startingHealth(hitDie, endMod, strMod),
  );
}
