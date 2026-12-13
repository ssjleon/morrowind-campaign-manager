/**
 * The sheet's custom dice roller: any dice with a modifier, for things the app doesn't roll
 * itself ("1d4 for the duration"). Pure; it never touches the character.
 */
import { RandomSource, rollDie } from './dice';
import { DiceExpression, formatDice } from './dice-expression';

export const CUSTOM_DICE = [20, 12, 100, 10, 8, 6, 4] as const;
export const MAX_CUSTOM_DICE = 20;
export const MAX_CUSTOM_MODIFIER = 999;

export interface CustomRoll {
  dice: number[];
  total: number;
  /** "2d6 + 1". */
  formula: string;
  /** "4, 3 + 1 = 8"; a lone die without a modifier: "3". */
  result: string;
  /** "2d6 + 1 → 4, 3 + 1 = 8". */
  text: string;
}

/** Why it can't be rolled, or null. */
export function customRollProblem({ count, modifier }: DiceExpression): string | null {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CUSTOM_DICE) {
    return `Roll 1 to ${MAX_CUSTOM_DICE} dice`;
  }
  if (!Number.isInteger(modifier) || Math.abs(modifier) > MAX_CUSTOM_MODIFIER) {
    return `The modifier is a whole number from -${MAX_CUSTOM_MODIFIER} to ${MAX_CUSTOM_MODIFIER}`;
  }
  return null;
}

export function customRoll(request: DiceExpression, random: RandomSource): CustomRoll {
  const { count, sides, modifier } = request;
  const dice = Array.from({ length: count }, () => rollDie(sides, random));
  const total = dice.reduce((a, b) => a + b, 0) + modifier;
  const sign = modifier > 0 ? ` + ${modifier}` : modifier < 0 ? ` - ${-modifier}` : '';
  const sum = count > 1 || modifier !== 0 ? ` = ${total}` : '';
  const formula = formatDice(request);
  const result = `${dice.join(', ')}${sign}${sum}`;
  return { dice, total, formula, result, text: `${formula} → ${result}` };
}
