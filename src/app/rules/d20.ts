import { RollPart } from '../models';
import { rollDie, RandomSource } from './dice';
import { formatParts, sumParts } from './roll-parts';
import { diceNeeded, RollMode } from './roll-mode';

export interface D20Roll {
  /** The die that counts, 1-20: with advantage the higher, with disadvantage the lower. */
  natural: number;
  /** Every d20 rolled, in order (one, or two with advantage or disadvantage). */
  dice: { value: number; dropped: boolean }[];
  total: number;
  /** Hit rolls only: a natural roll of `critMin` or more always hits and is a critical hit. */
  critical: boolean;
  /** Hit rolls only: a natural 1 always misses. */
  autoMiss: boolean;
  /** "17 / 6 → 17" (two dice), "17" (one), with a floor "4 → 10, Master Thief". */
  diceText: string;
  /** The journal's short form: "17 / 6 → 17 + 5 = 22". */
  short: string;
  /** "d20 (14) + Str 3 + Prof 2 + Fatigue -1 = 18". */
  detail: string;
}

export interface D20Options {
  hit?: boolean;
  critMin?: number;
  /** A d20 below `value` counts as `value` (Master Thief: proficient skill checks, 10). */
  floor?: { value: number; label: string } | null;
  /** Advantage rolls two d20 and keeps the higher, disadvantage the lower. */
  mode?: RollMode;
  /** Dice the player rolled themselves (as many as the mode needs) instead of `random`. */
  dice?: readonly number[];
}

/**
 * Rolls d20 + the parts. For hit rolls (`hit: true`) a natural 20 is a critical hit (19-20
 * for Keen weapons, `critMin` 19) and a natural 1 an automatic miss (Basic Rules,
 * "Critical hits"). Checks and saves have no criticals. With advantage or disadvantage,
 * criticals, natural 1s and the floor all look at the die that is kept.
 */
export function rollD20(
  parts: readonly RollPart[],
  random: RandomSource,
  options: D20Options = {},
): D20Roll {
  const mode = options.mode ?? 'normal';
  const values = Array.from(
    { length: diceNeeded(mode) },
    (_, i) => options.dice?.[i] ?? rollDie(20, random),
  );
  const natural = mode === 'disadvantage' ? Math.min(...values) : Math.max(...values);
  const kept = values.indexOf(natural);
  const floor = options.floor && natural < options.floor.value ? options.floor : null;
  const used = floor ? floor.value : natural;
  const bonus = sumParts(parts);
  const total = used + bonus;
  const hit = options.hit ?? false;

  const diceText =
    (values.length > 1 ? `${values.join(' / ')} → ${natural}` : `${natural}`) +
    (floor ? ` → ${used}, ${floor.label}` : '');
  const about = [mode === 'normal' ? null : mode, options.dice ? 'own dice' : null].filter(Boolean);
  const die = `d20 (${[diceText, ...about].join(', ')})`;
  const sum = parts.length ? `${die} + ${formatParts(parts)}` : die;
  return {
    natural,
    dice: values.map((value, i) => ({ value, dropped: i !== kept })),
    total,
    critical: hit && natural >= (options.critMin ?? 20),
    autoMiss: hit && natural === 1,
    diceText,
    short: `${diceText} ${bonus < 0 ? '-' : '+'} ${Math.abs(bonus)} = ${total}`,
    detail: `${sum} = ${total}`,
  };
}
