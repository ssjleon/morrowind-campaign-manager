import { EncumbranceTierName } from '../models';

/** How much weight a character can carry: Strength score × 25 (the score, not the mod). */
export function carryingCapacity(strength: number): number {
  return strength * 25;
}

/**
 * The encumbrance tier for carried weight (rules.json encumbrance):
 * Light up to 25% of capacity, Burdened 26-50%, Heavy 51-75%, Overloaded over 75%.
 *
 * Like fatigueBand, each tier runs from just above the previous one, so 25.5% is
 * Burdened. A capacity of 0 (or less) with any weight carried is Overloaded.
 */
export function encumbranceTier(weight: number, capacity: number): EncumbranceTierName {
  if (weight * 100 <= 25 * capacity) return 'Light';
  if (weight * 100 <= 50 * capacity) return 'Burdened';
  if (weight * 100 <= 75 * capacity) return 'Heavy';
  return 'Overloaded';
}
