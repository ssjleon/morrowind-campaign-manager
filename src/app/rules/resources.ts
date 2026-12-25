import {
  AttributeId,
  AttributeScores,
  FortifyEffect,
  FortifyTarget,
  PlayEffect,
} from '../models';
import { ATTRIBUTE_ABBR } from './roll-parts';
import { ATTRIBUTE_MAX, ATTRIBUTE_MIN } from './final-attributes';

/** The three pools the player tracks. */
export type PoolName = 'health' | 'magicka' | 'fatigue';
export type Pools = Record<PoolName, number>;
export const POOLS: readonly PoolName[] = ['health', 'magicka', 'fatigue'];

/** Taking damage (or spending): never below 0. */
export function damageResource(current: number, amount: number): number {
  return Math.max(0, current - amount);
}

/** Restoring: never above the (fortified) maximum. A value already above it stays. */
export function restoreResource(current: number, amount: number, max: number): number {
  return Math.max(current, Math.min(max, current + amount));
}

/** Every pool brought down to its maximum (after a maximum went down). */
export function clampPools(current: Pools, max: Pools): Pools {
  return {
    health: Math.min(current.health, max.health),
    magicka: Math.min(current.magicka, max.magicka),
    fatigue: Math.min(current.fatigue, max.fatigue),
  };
}

/** What a Fortify effect can raise. Every other `target` in the list is another kind of effect. */
const FORTIFY_TARGETS: ReadonlySet<string> = new Set<FortifyTarget>([
  ...POOLS,
  'armorClass',
  ...(Object.keys(ATTRIBUTE_ABBR) as AttributeId[]),
]);

/** The Fortify effects of the list (it also holds Feather, Burden, bound spells, diseases...). */
export function fortifyEffects(effects: readonly PlayEffect[]): FortifyEffect[] {
  return effects.filter((e): e is FortifyEffect => FORTIFY_TARGETS.has(e.target));
}

/** The total of the active Fortify effects on one target. */
export function fortifyBonus(effects: readonly PlayEffect[], target: FortifyTarget): number {
  return fortifyEffects(effects).reduce((sum, e) => (e.target === target ? sum + e.amount : sum), 0);
}

/**
 * A pool's maximum with Fortify effects: added after everything else, so Fortify Magicka
 * is not multiplied by the race and birthsign percentages (Basic Rules, Magicka).
 */
export function fortifiedMax(
  baseMax: number,
  effects: readonly PlayEffect[],
  pool: PoolName,
): number {
  return baseMax + fortifyBonus(effects, pool);
}

/**
 * Adding a Fortify Health / Magicka / Fatigue effect raises the maximum and the current
 * value by its amount. Other targets leave the pools alone.
 */
export function addFortify(
  effects: readonly PlayEffect[],
  current: Pools,
  effect: FortifyEffect,
): { effects: PlayEffect[]; current: Pools } {
  const pool = effect.target as PoolName;
  return {
    effects: [...effects, effect],
    current: POOLS.includes(pool) ? { ...current, [pool]: current[pool] + effect.amount } : current,
  };
}

/**
 * Removing a Fortify effect lowers the maximum; the current values are clamped to the
 * new maximums, which the caller works out from the remaining effects (`maxAfter`).
 */
export function removeFortify(
  effects: readonly PlayEffect[],
  current: Pools,
  id: string,
  maxAfter: (effects: PlayEffect[]) => Pools,
): { effects: PlayEffect[]; current: Pools } {
  const remaining = effects.filter((e) => e.id !== id);
  return { effects: remaining, current: clampPools(current, maxAfter(remaining)) };
}

/**
 * An attribute's current score: the final score − Damage + Fortify, 1-30 (Basic Rules: scores
 * range from 1 to 30).
 */
export function effectiveAttribute(finalScore: number, damage: number, fortify: number): number {
  return Math.min(ATTRIBUTE_MAX, Math.max(ATTRIBUTE_MIN, finalScore - damage + fortify));
}

export function effectiveAttributes(
  finals: AttributeScores,
  damage: Partial<Record<AttributeId, number>>,
  effects: readonly PlayEffect[],
): AttributeScores {
  return Object.fromEntries(
    (Object.keys(finals) as AttributeId[]).map((a) => [
      a,
      effectiveAttribute(finals[a], damage[a] ?? 0, fortifyBonus(effects, a)),
    ]),
  ) as AttributeScores;
}

/**
 * The stored damage that counts: older characters may hold enough to take a score to 0, which
 * now stops at 1.
 */
export function countedDamage(
  damage: Partial<Record<AttributeId, number>>,
  finals: AttributeScores,
): Partial<Record<AttributeId, number>> {
  return Object.fromEntries(
    (Object.entries(damage) as [AttributeId, number][]).map(([a, n]) => [
      a,
      Math.min(n, finals[a] - ATTRIBUTE_MIN),
    ]),
  );
}

/**
 * Damaging an attribute: the damage never takes the unfortified score below 1. `finalScore` is
 * the score without what diseases drained.
 */
export function damageAttributeScore(
  damageSoFar: number,
  amount: number,
  finalScore: number,
): number {
  return Math.max(damageSoFar, Math.min(finalScore - ATTRIBUTE_MIN, damageSoFar + amount));
}

/** Restoring an attribute: never above its own normal (unfortified) score, i.e. damage ≥ 0. */
export function restoreAttributeScore(damageSoFar: number, amount: number): number {
  return Math.max(0, damageSoFar - amount);
}
