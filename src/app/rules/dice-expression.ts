import { RollPart } from '../models';
import { rollDie, RandomSource } from './dice';
import { formatParts, sumParts } from './roll-parts';

/** A dice expression such as "2d8" or "1d4-1": count × d(sides) + modifier. */
export interface DiceExpression {
  count: number;
  sides: number;
  modifier: number;
}

/** Parses "1d12", "2d6+1", "1d4-1" (spaces allowed). Throws on anything else. */
export function parseDice(text: string): DiceExpression {
  const match = /^\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(text);
  if (!match) throw new Error(`Not a dice expression: "${text}"`);
  const modifier = match[3] ? Number(match[4]) * (match[3] === '-' ? -1 : 1) : 0;
  return { count: Number(match[1]), sides: Number(match[2]), modifier };
}

/** Two dice texts rolled together: "8d6" and "2d6" are "10d6". Only for the same die. */
export function addDice(a: string, b: string): string {
  const [x, y] = [parseDice(a), parseDice(b)];
  if (x.sides !== y.sides) throw new Error(`Different dice: "${a}" and "${b}"`);
  return `${x.count + y.count}d${x.sides}`;
}

/** "1d8", "1d8 + 3", "1d4 - 1". */
export function formatDice(expr: DiceExpression): string {
  // No dice (a non-Monk unarmed strike: 1 + mod): only the number.
  if (expr.count === 0) return String(expr.modifier);
  const dice = `${expr.count}d${expr.sides}`;
  if (expr.modifier === 0) return dice;
  return `${dice} ${expr.modifier > 0 ? '+' : '-'} ${Math.abs(expr.modifier)}`;
}

/** Damage dice plus labelled modifiers, e.g. "1d8" + Material 4 + Str 3. */
export interface DamageFormula {
  dice: DiceExpression;
  /** Modifiers added once (also on a critical hit). */
  parts: RollPart[];
  /** Dice that roll `max` or less are rolled again once (Two-Handed fighting style). */
  rerollLow?: { max: number; label: string };
  /** The result is never below this (e.g. "1d4-1 points (minimum 1)"). */
  minimum?: number;
}

/** What a damage button shows: "1d8 + 7" (the dice and the modifiers added up). */
export function formatDamage(formula: DamageFormula): string {
  const modifier = formula.dice.modifier + sumParts(formula.parts);
  return formatDice({ ...formula.dice, modifier });
}

export interface DamageRoll {
  dice: number[];
  critical: boolean;
  total: number;
  /** e.g. "2d8 (3, 7) + Str 3 = 13", "Critical: 4d6 (1, 6, 2, 5) = 14". */
  detail: string;
}

/**
 * Rolls damage. On a critical hit every die is rolled twice as often (2d6 becomes 4d6);
 * modifiers are added once (Basic Rules, "Critical hits").
 */
export function rollDamage(
  formula: DamageFormula,
  random: RandomSource,
  critical = false,
): DamageRoll {
  const { count, sides, modifier } = formula.dice;
  const n = critical ? count * 2 : count;
  const first = Array.from({ length: n }, () => rollDie(sides, random));
  const reroll = formula.rerollLow;
  const dice = first.map((d) => (reroll && d <= reroll.max ? rollDie(sides, random) : d));
  const rerolled = first.flatMap((d, i) => (reroll && d <= reroll.max ? [`${d}→${dice[i]}`] : []));
  const parts =
    modifier === 0 ? formula.parts : [{ label: 'Mod', value: modifier }, ...formula.parts];
  const raw = dice.reduce((a, b) => a + b, 0) + sumParts(parts);
  const total = Math.max(formula.minimum ?? 0, raw);
  const rolled = `${n}d${sides} (${dice.join(', ')})`;
  const sum =
    n === 0 ? formatParts(parts) : parts.length ? `${rolled} + ${formatParts(parts)}` : rolled;
  const minimumNote = total !== raw ? ` (minimum ${formula.minimum})` : '';
  const rerollNote = rerolled.length ? ` (${reroll!.label}: rerolled ${rerolled.join(', ')})` : '';
  return {
    dice,
    critical,
    total,
    detail: `${critical ? 'Critical: ' : ''}${sum} = ${total}${minimumNote}${rerollNote}`,
  };
}
