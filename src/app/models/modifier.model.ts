/**
 * A mechanical effect from a race or birthsign, in the one shape the rules engine reads.
 * Birthsigns store these directly in birthsigns.json; races are converted into them
 * by raceModifiers() in src/app/rules/.
 *
 * This is a "discriminated union": `type` tells TypeScript which other fields exist,
 * so `switch (modifier.type)` narrows to the right shape in each case.
 */
import { ArmorType, AttributeId } from './common';

export type Modifier =
  | { type: 'attribute'; attribute: AttributeId; value: number }
  /** Bonus to checks with a skill (or to hit, for weapon and magic skills). `skill` is Skill.name. */
  | { type: 'skill'; skill: string; value: number }
  /** Percentage bonus to base magicka. All percentages are added together, then applied once. */
  | { type: 'magickaPercent'; value: number }
  /** The Warrior: a to-hit bonus rolled once at character creation (Character.birthsignRoll). */
  | { type: 'meleeHitBonus'; roll: string; note: string }
  /** The Thief: adds an attribute modifier to AC a second time while wearing this armor type. */
  | { type: 'acAttributeAgain'; attribute: AttributeId; armorType: ArmorType }
  /** The Lord: reduces fire damage taken, e.g. by "half level". */
  | { type: 'fireDamageTaken'; value: string }
  /**
   * Damage multipliers against a damage type or effect, e.g. "fire" or "poison spells"
   * (immunity x0, resistance x0.5, weakness x2; see rules.json damageMultipliers).
   */
  | { type: 'immunity' | 'resistance' | 'weakness'; to: string }
  /** The Atronach: magicka does not come back from rest. */
  | { type: 'noRestMagickaRecovery' };

export type ModifierType = Modifier['type'];
