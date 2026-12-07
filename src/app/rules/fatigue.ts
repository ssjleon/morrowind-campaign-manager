import { EncumbranceTierName, FatigueBandName } from '../models';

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
