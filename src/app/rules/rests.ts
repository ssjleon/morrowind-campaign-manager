import { Modifier } from '../models';
import { Pools } from './resources';

/** How often a limited power can be used, from texts such as "1 per long rest". */
export interface PowerUses {
  max: number;
  /** "per day" powers count as long-rest powers: a long rest is once per 24 hours. */
  recharge: 'long' | 'short';
}

/** Reads a race trait's or birthsign feature's `uses` text; null if it isn't one we know. */
export function parsePowerUses(text: string | undefined): PowerUses | null {
  const match = /^(\d+) per (long rest|short rest|day)$/i.exec(text?.trim() ?? '');
  if (!match) return null;
  return {
    max: Number(match[1]),
    recharge: match[2].toLowerCase() === 'short rest' ? 'short' : 'long',
  };
}

/** Hit dice the character can still spend: one per level, refilled by a long rest. */
export function hitDiceAvailable(level: number, hitDiceSpent: number): number {
  return Math.max(0, level - hitDiceSpent);
}

/** Health healed by one hit die on a short rest: the roll + Endurance mod, at least 1. */
export function hitDieHealing(roll: number, endMod: number): number {
  return Math.max(1, roll + endMod);
}

export interface RestState {
  current: Pools;
  hitDiceSpent: number;
  powerUses: Record<string, number>;
}

/**
 * Short rest (1 hour): fatigue comes back in full, magicka doesn't, and each hit die spent
 * heals its roll + Endurance mod (Basic Rules, Resting). `rolls` are the dice rolled, one
 * per hit die spent; the caller offers only as many as are available. Powers that come back
 * on a short rest (`shortRestPowers`) are reset.
 */
export function shortRest(
  state: RestState,
  max: Pools,
  rolls: readonly number[],
  endMod: number,
  shortRestPowers: readonly string[] = [],
): RestState & { healed: number } {
  const healing = rolls.reduce((sum, r) => sum + hitDieHealing(r, endMod), 0);
  const health = Math.min(max.health, state.current.health + healing);
  const powerUses = { ...state.powerUses };
  for (const key of shortRestPowers) delete powerUses[key];
  return {
    current: {
      ...state.current,
      health: Math.max(state.current.health, health),
      fatigue: max.fatigue,
    },
    hitDiceSpent: state.hitDiceSpent + rolls.length,
    powerUses,
    healed: Math.max(0, health - state.current.health),
  };
}

/**
 * Long rest (8 hours): all health, magicka, fatigue and hit dice come back, and every
 * power's uses are reset. The Atronach (noRestMagickaRecovery) gets no magicka from
 * resting. Fortify effects are not touched: they last until the player removes them.
 */
export function longRest(state: RestState, max: Pools, modifiers: readonly Modifier[]): RestState {
  const noMagicka = modifiers.some((m) => m.type === 'noRestMagickaRecovery');
  return {
    current: {
      health: Math.max(state.current.health, max.health),
      magicka: noMagicka ? state.current.magicka : Math.max(state.current.magicka, max.magicka),
      fatigue: Math.max(state.current.fatigue, max.fatigue),
    },
    hitDiceSpent: 0,
    powerUses: {},
  };
}
