import { EncumbranceTierName, PlayEffect, RollPart } from '../models';
import { carryEffects } from './carry';
import { sumParts } from './roll-parts';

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

export interface CarryLoad {
  /** What you carry, and each Burden on you. */
  loadParts: RollPart[];
  load: number;
  /** Strength × 25, and each Feather on you. */
  capacityParts: RollPart[];
  capacity: number;
  tier: EncumbranceTierName;
}

/** The load and the capacity with every Feather and Burden, and the tier they give. */
export function carryLoad(
  weight: number,
  strength: number,
  effects: readonly PlayEffect[],
): CarryLoad {
  const parts = (kind: 'feather' | 'burden'): RollPart[] =>
    carryEffects(effects, kind).map((e) => ({ label: e.source, value: e.amount }));
  const loadParts = [{ label: 'Carried', value: weight }, ...parts('burden')];
  const capacityParts = [
    { label: `Strength (${strength} × 25)`, value: carryingCapacity(strength) },
    ...parts('feather'),
  ];
  // Weights have one decimal (arrows weigh 0.1).
  const load = Math.round(sumParts(loadParts) * 10) / 10;
  const capacity = sumParts(capacityParts);
  return { loadParts, load, capacityParts, capacity, tier: encumbranceTier(load, capacity) };
}
