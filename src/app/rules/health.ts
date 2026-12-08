import { HitDie } from '../models';
import { dieMax } from './rolls';

/**
 * Level 1 health: the hit die's maximum + Endurance mod + Strength mod (Basic Rules,
 * "Derived Attributes"). Never below 1, so a character always starts conscious.
 */
export function startingHealth(hitDie: HitDie, endMod: number, strMod: number): number {
  return Math.max(1, dieMax(hitDie) + endMod + strMod);
}
