/**
 * Using enchantments (Armory, "Used" and "Strikes") and Overcharge Item (Classes, Enchanter
 * level 11: "When you use a Used or Strikes enchantment, you can spend one extra use to
 * overcharge it: its damage or healing dice are rolled twice, or its DC is +2, your
 * choice."). Pure.
 *
 * "Rolled twice" is read like a critical hit (Basic Rules: "roll all of the attack's damage
 * dice twice and add them together (modifiers are added once)"): the dice count doubles. The
 * books don't say what happens when both apply; we let them stack (each doubles), so an
 * overcharged 1d8 is 2d8 and 4d8 on a critical hit.
 */
import { RollPart, UsedDice } from '../models';
import { CatalogEntry } from './catalog';
import { DamageFormula, parseDice } from './dice-expression';
import { ITEM_DC_TEXT, MAKER_DC_TEXT } from './enchantment';

export type OverchargeChoice = 'dice' | 'dc';

/** What Overcharge Item's "DC +2" adds. */
export const OVERCHARGE_DC_BONUS = 2;

/** The choice, as the player picks it. */
export const OVERCHARGE_CHOICES: readonly { value: OverchargeChoice; label: string }[] = [
  { value: 'dice', label: 'Roll dice twice' },
  { value: 'dc', label: 'DC +2' },
];

/** The dice rolled twice (2d6 -> 4d6), modifiers once. A critical doubles it again. */
export function diceTwice(formula: DamageFormula): DamageFormula {
  return { ...formula, dice: { ...formula.dice, count: formula.dice.count * 2 } };
}

/** The DC with the overcharge's +2 when that was chosen; null stays null. */
export function overchargedDC(dc: number | null, choice: OverchargeChoice | null): number | null {
  return dc !== null && choice === 'dc' ? dc + OVERCHARGE_DC_BONUS : dc;
}

/** "dice rolled twice", "DC 14 (12 + 2)" or "DC +2" (an enchantment without a DC). */
export function overchargeText(choice: OverchargeChoice, dc: number | null): string {
  if (choice === 'dice') return 'its dice rolled twice';
  return dc === null
    ? `its DC +${OVERCHARGE_DC_BONUS}`
    : `DC ${dc + OVERCHARGE_DC_BONUS} (${dc} + ${OVERCHARGE_DC_BONUS})`;
}

/** One roll of a Used enchantment, e.g. "2d8 fire" after a hit. */
export interface UsedRoll {
  label: string;
  formula: DamageFormula;
  /** Rolled after the enchantment's spell attack hits (and doubled on a critical). */
  onHit: boolean;
}

export interface UsedEffect {
  text: string;
  rolls: UsedRoll[];
  /** The hit roll of an enchantment that makes a spell attack; null when it makes none. */
  hitParts: RollPart[] | null;
  /** The save DC when the text has a save (with the overcharge's +2); null otherwise. */
  saveDC: number | null;
}

/** Whether an enchantment's text calls for a saving throw. */
export function hasSave(text: string): boolean {
  return /\bsave\b|\bDC \d/i.test(text);
}

/** The save DC of an enchantment whose text calls for a save, and where the number comes from. */
export function itemSaveDC(
  enchantment: Pick<NonNullable<CatalogEntry['enchantment']>, 'text' | 'saveDC'> | null | undefined,
  homemade: boolean,
): { value: number; text: string } | null {
  if (!enchantment || enchantment.saveDC === null || !hasSave(enchantment.text)) return null;
  return { value: enchantment.saveDC, text: homemade ? MAKER_DC_TEXT : ITEM_DC_TEXT };
}

function usedRoll(d: UsedDice, overcharge: OverchargeChoice | null): UsedRoll | null {
  try {
    const formula: DamageFormula = { dice: parseDice(d.dice), parts: [] };
    const twice = overcharge === 'dice';
    const label = d.type ? `${d.dice} ${d.type}` : d.dice;
    return {
      label: twice ? `${label}, rolled twice (Overcharge)` : label,
      formula: twice ? diceTwice(formula) : formula,
      onHit: !!d.onHit,
    };
  } catch {
    return null;
  }
}

/**
 * The item's Used enchantment and what it rolls; with `overcharge` the dice rolled twice or
 * the DC +2. Null when it has no Used enchantment.
 */
export function usedOf(
  entry: CatalogEntry | undefined,
  overcharge: OverchargeChoice | null = null,
): UsedEffect | null {
  const e = entry?.enchantment;
  if (!e || e.kind !== 'used') return null;
  const rolls = (e.usedDice ?? []).flatMap((d) => {
    const roll = usedRoll(d, overcharge);
    return roll ? [roll] : [];
  });
  const attack = rolls.some((r) => r.onHit) && e.spellAttack !== null;
  return {
    text: e.text,
    rolls,
    hitParts: attack ? [{ label: 'Enchantment', value: e.spellAttack! }] : null,
    saveDC: hasSave(e.text) ? overchargedDC(e.saveDC, overcharge) : null,
  };
}
