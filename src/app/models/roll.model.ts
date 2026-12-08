/**
 * A die result the player chose or rolled, saved on the character because it can't be
 * worked out again later. Valid ranges and averages are in src/app/rules/rolls.ts.
 */

/**
 * - 'rolled': rolled by the in-app dice roller.
 * - 'manual': the player rolled real or online dice and typed the result.
 * - 'average': the fixed average value, taken instead of rolling.
 */
export type RollMethod = 'average' | 'rolled' | 'manual';

export interface Roll<M extends RollMethod = RollMethod> {
  method: M;
  value: number;
}

/** Attribute scores (4d6 drop lowest) have no average option. */
export type AttributeRoll = Roll<'rolled' | 'manual'>;

/** One in-app attribute roll: four d6; `dropped` is the index of the lowest die. */
export interface AttributeDiceSet {
  dice: number[];
  dropped: number;
}

/**
 * What a roll is for, which decides its valid range:
 * - 'health': one hit die per level after 1 (the Endurance mod is added by the rules engine).
 * - 'warwyrd': The Warrior birthsign's 3d4, keep the highest.
 * - 'attribute': one attribute score, 4d6 drop the lowest.
 */
export type RollKind = 'health' | 'warwyrd' | 'attribute';
