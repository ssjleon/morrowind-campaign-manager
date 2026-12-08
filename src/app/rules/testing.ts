/**
 * Spec-only helpers for fixed dice. Nothing in the app imports this file, so it never
 * reaches the bundle.
 */
import { RandomSource } from './dice';

/** The random value that makes a d`sides` roll show `value`. */
export const face = (value: number, sides: number) => (value - 1) / sides;

/** A random source that rolls the given faces in turn: dice([14, 20], [3, 6]) → d20 14, d6 3. */
export function dice(...rolls: [value: number, sides: number][]): RandomSource {
  let i = 0;
  return () => {
    const [value, sides] = rolls[i++ % rolls.length];
    return face(value, sides);
  };
}
