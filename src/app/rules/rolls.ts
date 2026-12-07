import { HitDie, Roll, RollKind } from '../models';

/** Lowest and highest valid result, both inclusive. */
export interface RollRange {
  min: number;
  max: number;
}

const HIT_DIE_MAX: Record<HitDie, number> = { d8: 8, d10: 10, d12: 12 };

/** Warwyrd: 3d4, keep the highest die. */
const WARWYRD_RANGE: RollRange = { min: 1, max: 4 };
const WARWYRD_AVERAGE = 3;

/** Attribute score: 4d6, drop the lowest, so 3 (1+1+1) to 18 (6+6+6). */
const ATTRIBUTE_RANGE: RollRange = { min: 3, max: 18 };

/** The highest number on a hit die, e.g. 12 for a d12. */
export function dieMax(die: HitDie): number {
  return HIT_DIE_MAX[die];
}

/**
 * The valid range for a roll. Health needs the class's hit die.
 * (The two "overload" signatures make TypeScript require `die` for 'health' only.)
 */
export function rollRange(kind: 'health', die: HitDie): RollRange;
export function rollRange(kind: 'warwyrd' | 'attribute'): RollRange;
export function rollRange(kind: RollKind, die?: HitDie): RollRange {
  switch (kind) {
    case 'health':
      if (!die) throw new Error('rollRange: a hit die is needed for health rolls');
      return { min: 1, max: dieMax(die) };
    case 'warwyrd':
      return WARWYRD_RANGE;
    case 'attribute':
      return ATTRIBUTE_RANGE;
  }
}

/**
 * The fixed value used when the player takes the average instead of rolling.
 * Health: hit die / 2 + 1 (d12 = 7, d10 = 6, d8 = 5). Warwyrd: 3.
 * Attributes have no average, so 'attribute' is not accepted.
 */
export function averageRoll(kind: 'health', die: HitDie): number;
export function averageRoll(kind: 'warwyrd'): number;
export function averageRoll(kind: 'health' | 'warwyrd', die?: HitDie): number {
  if (kind === 'warwyrd') return WARWYRD_AVERAGE;
  if (!die) throw new Error('averageRoll: a hit die is needed for health rolls');
  return dieMax(die) / 2 + 1;
}

/** True if `value` is a whole number inside the valid range for this kind of roll. */
export function isValidRoll(kind: 'health', value: number, die: HitDie): boolean;
export function isValidRoll(kind: 'warwyrd' | 'attribute', value: number): boolean;
export function isValidRoll(kind: RollKind, value: number, die?: HitDie): boolean {
  if (!Number.isInteger(value)) return false; // also rejects NaN and Infinity
  const range = kind === 'health' ? rollRange(kind, die!) : rollRange(kind);
  return value >= range.min && value <= range.max;
}

/**
 * Checks a saved roll: 'rolled' and 'manual' values must be in range, and 'average'
 * must hold exactly the average (and is never allowed for attributes).
 */
export function isValidStoredRoll(kind: 'health', roll: Roll, die: HitDie): boolean;
export function isValidStoredRoll(kind: 'warwyrd' | 'attribute', roll: Roll): boolean;
export function isValidStoredRoll(kind: RollKind, roll: Roll, die?: HitDie): boolean {
  switch (roll.method) {
    case 'average':
      if (kind === 'attribute') return false;
      return roll.value === (kind === 'health' ? averageRoll(kind, die!) : averageRoll(kind));
    case 'rolled':
    case 'manual':
      return kind === 'health'
        ? isValidRoll(kind, roll.value, die!)
        : isValidRoll(kind, roll.value);
    default:
      return false; // unknown method, e.g. bad data read from Firestore
  }
}
