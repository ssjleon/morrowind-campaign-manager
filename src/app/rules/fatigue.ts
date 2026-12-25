import { EncumbranceTierName, FatigueBandName, PlayEffect, RegenEffect, RollPart } from '../models';
import { sumParts, withoutZeros } from './roll-parts';

/** Max fatigue: 8 + Strength, Endurance, Agility and Willpower mods, never below 1. */
export function maxFatigue(strMod: number, endMod: number, agiMod: number, wilMod: number): number {
  return Math.max(1, 8 + strMod + endMod + agiMod + wilMod);
}

/** Change to fatigue regen per encumbrance tier (rules.json encumbrance); null = no regen. */
const REGEN_PENALTY: Record<EncumbranceTierName, number | null> = {
  Light: 0,
  Burdened: -1,
  Heavy: -2,
  Overloaded: null,
};

/**
 * Fatigue regained per round: 1 + Endurance mod (minimum 1), then the encumbrance
 * tier's penalty. Overloaded gives 0. The result never goes below 0, so a heavy load
 * stops regen but doesn't drain fatigue.
 */
export function fatigueRegen(endMod: number, encumbrance: EncumbranceTierName): number {
  const penalty = REGEN_PENALTY[encumbrance];
  if (penalty === null) return 0;
  return Math.max(0, Math.max(1, 1 + endMod) + penalty);
}

/** Fatigue regained at the end of a turn, with its breakdown. */
export interface FatigueRecovery {
  amount: number;
  parts: RollPart[];
  /** Why nothing is regained, or null. */
  problem: string | null;
}

/**
 * What the character regains at the end of a turn (Basic Rules, Fatigue): 1 + Endurance mod
 * (minimum 1), less the load's penalty, plus what items give. Overloaded is "No regen", items
 * included. The parts always add up to the amount.
 */
export function fatigueRecovery(
  endMod: number,
  encumbrance: EncumbranceTierName,
  items: readonly RollPart[] = [],
): FatigueRecovery {
  const penalty = REGEN_PENALTY[encumbrance];
  if (penalty === null) {
    return { amount: 0, parts: [], problem: 'Overloaded: you regain no fatigue' };
  }
  const parts = withoutZeros(
    [
      { label: 'Base', value: 1 },
      { label: 'End', value: endMod },
      { label: 'Minimum 1', value: Math.max(0, -endMod) },
      { label: encumbrance, value: penalty },
      ...items,
    ],
    ['End'],
  );
  const total = sumParts(parts);
  if (total <= 0) {
    if (total < 0) parts.push({ label: 'Never below 0', value: -total });
    return { amount: 0, parts, problem: `${encumbrance} load: you regain no fatigue` };
  }
  return { amount: total, parts, problem: null };
}

export const isRegen = (effect: PlayEffect): effect is RegenEffect =>
  effect.target === 'fatigueRegen';

export function regenEffects(effects: readonly PlayEffect[]): RegenEffect[] {
  return effects.filter(isRegen);
}

/** Adds one; using the same item again only starts it again. */
export function withRegen(effects: readonly PlayEffect[], added: RegenEffect): PlayEffect[] {
  return [...effects.filter((e) => !(isRegen(e) && e.source === added.source)), added];
}

/** "+1 fatigue each turn". */
export const regenText = (effect: Pick<RegenEffect, 'amount'>): string =>
  `+${effect.amount} fatigue each turn`;

/**
 * The fatigue band for current fatigue out of max (rules.json fatigue.bands):
 * Fresh above 75%, Steady 50-75%, Winded 25-49%, Weary above 0, Collapsed at 0.
 *
 * The book gives whole percentages, so a value such as 49.5% falls between two rows;
 * each band here starts at its lower bound and runs up to the next band, so 49.5% is
 * Winded and 24.9% is Weary. Comparing `current * 100` with `percent * max` keeps
 * the maths in whole numbers (no rounding errors from dividing).
 */
export function fatigueBand(current: number, max: number): FatigueBandName {
  if (current <= 0) return 'Collapsed';
  if (current * 100 > 75 * max) return 'Fresh';
  if (current * 100 >= 50 * max) return 'Steady';
  if (current * 100 >= 25 * max) return 'Winded';
  return 'Weary';
}

const BAND_MODIFIER: Record<FatigueBandName, number | null> = {
  Fresh: 1,
  Steady: 0,
  Winded: -1,
  Weary: -2,
  Collapsed: null,
};

/**
 * The bonus or penalty a band gives to d20 rolls (attack, spell hit and so on).
 * Null for Collapsed: a collapsed character can't act, so there is no roll to modify.
 */
export function fatigueBandModifier(band: FatigueBandName): number | null {
  return BAND_MODIFIER[band];
}
