import { AttributeDiceSet } from '../models';

/**
 * The in-app dice roller. `random` returns a number in [0, 1), like Math.random; the app
 * passes Math.random (through the DICE_RANDOM token) and tests pass fixed sequences.
 */
export type RandomSource = () => number;

/** One die with `sides` faces: 1 to sides. */
export function rollDie(sides: number, random: RandomSource): number {
  return Math.floor(random() * sides) + 1;
}

/** Rolls 4d6 and marks the lowest die (the first one, if several tie) as dropped. */
export function rollAttributeSet(random: RandomSource): AttributeDiceSet {
  const dice = [0, 1, 2, 3].map(() => rollDie(6, random));
  return { dice, dropped: dice.indexOf(Math.min(...dice)) };
}

/** The score of a set: the three dice that were kept. */
export function attributeSetScore(set: AttributeDiceSet): number {
  return set.dice.reduce((sum, die, i) => (i === set.dropped ? sum : sum + die), 0);
}

/** Eight attribute sets, one per attribute: the pool the player assigns from. */
export function rollAttributePool(random: RandomSource): AttributeDiceSet[] {
  return Array.from({ length: 8 }, () => rollAttributeSet(random));
}

/** The Warrior's Warwyrd: 3d4, keep the highest. */
export function rollWarwyrd(random: RandomSource): number[] {
  return [0, 1, 2].map(() => rollDie(4, random));
}

export function warwyrdValue(dice: number[]): number {
  return Math.max(...dice);
}
