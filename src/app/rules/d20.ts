import { RollPart } from '../models';
import { rollDie, RandomSource } from './dice';
import { formatParts, sumParts } from './roll-parts';

export interface D20Roll {
  /** The die itself, 1-20. */
  natural: number;
  total: number;
  /** Hit rolls only: a natural roll of `critMin` or more always hits and is a critical hit. */
  critical: boolean;
  /** Hit rolls only: a natural 1 always misses. */
  autoMiss: boolean;
  /** "d20 (14) + Str 3 + Prof 2 + Fatigue -1 = 18". */
  detail: string;
}

/**
 * Rolls d20 + the parts. For hit rolls (`hit: true`) a natural 20 is a critical hit (19-20
 * for Keen weapons, `critMin` 19) and a natural 1 an automatic miss (Basic Rules,
 * "Critical hits"). Checks and saves have no criticals.
 */
export function rollD20(
  parts: readonly RollPart[],
  random: RandomSource,
  options: {
    hit?: boolean;
    critMin?: number;
    /** A d20 below `value` counts as `value` (Master Thief: proficient skill checks, 10). */
    floor?: { value: number; label: string } | null;
  } = {},
): D20Roll {
  const natural = rollDie(20, random);
  const floor = options.floor && natural < options.floor.value ? options.floor : null;
  const used = floor ? floor.value : natural;
  const total = used + sumParts(parts);
  const hit = options.hit ?? false;
  const die = floor ? `d20 (${natural} → ${used}, ${floor.label})` : `d20 (${natural})`;
  const sum = parts.length ? `${die} + ${formatParts(parts)}` : die;
  return {
    natural,
    total,
    critical: hit && natural >= (options.critMin ?? 20),
    autoMiss: hit && natural === 1,
    detail: `${sum} = ${total}`,
  };
}
