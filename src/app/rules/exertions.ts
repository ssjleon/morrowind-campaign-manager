/**
 * Exertions (Basic Rules, Fatigue Costs): power attacks, shield bashes, blocks, sprints and
 * leaps cost fatigue, paid when you act. They are unavailable while Weary (or Collapsed), and
 * you can't take one you can't afford. Dual wielding and off-hand attacks (Basic Rules,
 * Attacking). The load counts too (Basic Rules, Encumbrance): Burdened makes a sprint cost 3,
 * Heavy allows no sprinting or leaping, Overloaded no exertions at all. Pure functions.
 */
import {
  ArmorType,
  EncumbranceTierName,
  Exertion,
  FatigueBandName,
  RollPart,
  Weapon,
} from '../models';
import { AppliedModifier, ofType } from './features';

export type ExertionId = Exertion | 'shieldBash';

export const EXERTION_LABEL: Record<ExertionId, string> = {
  powerAttack: 'Power attack',
  dualPowerAttack: 'Dual-wielding power attack',
  shieldBash: 'Shield bash',
  block: 'Block',
  sprint: 'Sprint',
  leap: 'Leap',
};

/** The book's costs; a power attack's depends on the weapon (`powerAttackCost`). */
export const EXERTION_BASE_COST: Record<Exclude<ExertionId, 'powerAttack'>, number> = {
  dualPowerAttack: 3,
  shieldBash: 2,
  block: 1,
  sprint: 2,
  leap: 2,
};

/** Power attack cost by weapon: short blades 1, two-handed weapons 3, all others 2. */
export function powerAttackCost(weapon: Pick<Weapon, 'skill' | 'hands'>): number {
  if (weapon.skill === 'Short Blade') return 1;
  return weapon.hands === 2 ? 3 : 2;
}

/**
 * The cost: Burdened adds 1 to a sprint, then features: `value` sets it (Conditioned: Block 0), `minus` lowers it, never
 * below 1 (Conditioned: power attacks -1). The parts say why ("Power attack 2",
 * "Conditioned -1").
 */
export function exertionCost(
  id: ExertionId,
  base: number,
  applied: readonly AppliedModifier[],
  tier: EncumbranceTierName,
): { cost: number; parts: RollPart[] } {
  const parts: RollPart[] = [{ label: EXERTION_LABEL[id], value: base }];
  let cost = base;
  if (id === 'sprint' && tier === 'Burdened') {
    parts.push({ label: 'Burdened', value: 1 });
    cost += 1;
  }
  const mods = ofType(applied, 'exertionCost').filter((a) => a.modifier.exertion === id);
  for (const a of mods) {
    if (a.modifier.value === undefined) continue;
    if (a.modifier.value !== cost)
      parts.push({ label: a.feature.name, value: a.modifier.value - cost });
    cost = a.modifier.value;
  }
  for (const a of mods) {
    if (a.modifier.minus === undefined || cost <= 1) continue;
    const after = Math.max(1, cost - a.modifier.minus);
    parts.push({ label: a.feature.name, value: after - cost });
    cost = after;
  }
  return { cost, parts };
}

/** Why no exertion can be taken in this band (Basic Rules, Weary limit), or null. */
export function exhaustedProblem(band: FatigueBandName): string | null {
  return band === 'Weary' || band === 'Collapsed'
    ? `${band}: power attacks, sprints, leaps, shield bashes and blocks are unavailable`
    : null;
}

/** Why an exertion can't be taken now (Weary, Collapsed, the load, not enough fatigue), or null. */
export function exertionProblem(
  id: ExertionId,
  cost: number,
  fatigue: number,
  band: FatigueBandName,
  tier: EncumbranceTierName,
): string | null {
  const exhausted = exhaustedProblem(band);
  if (exhausted) return exhausted;
  if (tier === 'Overloaded') {
    return 'Overloaded: you carry too much for power attacks, sprints, leaps, shield bashes and blocks';
  }
  if (tier === 'Heavy' && (id === 'sprint' || id === 'leap')) {
    return 'Heavy load: no sprinting or leaping';
  }
  if (cost > fatigue) {
    return `Not enough fatigue for ${EXERTION_LABEL[id].toLowerCase()} (needs ${cost}, you have ${fatigue})`;
  }
  return null;
}

/** Shield bash damage: 1d4 / 1d6 / 1d8 (light / medium / heavy shield) + Strength mod. */
export function shieldBashDice(type: ArmorType): string {
  if (type === 'Heavy') return '1d8';
  if (type === 'Medium') return '1d6';
  return '1d4';
}

/**
 * Dual wielding: two one-handed weapons held, both Light (Basic Rules), or any one-handed
 * ones with a feature that allows it (Twin Fury).
 */
export function canDualWield(
  weapons: readonly Pick<Weapon, 'hands' | 'properties'>[],
  anyOneHanded: boolean,
): boolean {
  return (
    weapons.length >= 2 &&
    weapons.every((w) => w.hands === 1 && (anyOneHanded || w.properties.includes('Light')))
  );
}
