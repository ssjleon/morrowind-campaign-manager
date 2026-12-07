import { HitDie } from '../models';
import { attributeModifier } from './attributes';
import { dieMax } from './rolls';

/** Attribute scores a character had at level 1, as far as Health needs them. */
export interface HealthAtLevel1 {
  strength: number;
  endurance: number;
}

/** One level after level 1. */
export interface HealthLevelUp {
  /** The hit die value for this level (the `value` of an entry in Character.healthRolls). */
  roll: number;
  /** Endurance score at this level, including any Attribute Score Improvement taken at it. */
  endurance: number;
}

/**
 * Maximum Health (Basic Rules, "Derived Attributes"):
 * - Level 1: hit die maximum + Endurance mod + Strength mod.
 * - Each level after: hit die roll + Endurance mod, at least 1 (house rule: a level up
 *   never gives 0 or less).
 *
 * Each level uses the scores the character had at that level, so raising Endurance later
 * does not change Health already gained. The character's level is levelUps.length + 1.
 */
export function maxHealth(
  hitDie: HitDie,
  level1: HealthAtLevel1,
  levelUps: readonly HealthLevelUp[],
): number {
  let health =
    dieMax(hitDie) + attributeModifier(level1.endurance) + attributeModifier(level1.strength);

  for (const levelUp of levelUps) {
    health += Math.max(1, levelUp.roll + attributeModifier(levelUp.endurance));
  }

  return health;
}
