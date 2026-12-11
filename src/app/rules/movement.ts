import { EncumbranceTierName } from '../models';

/** Movement in feet: 30 + 10 × Speed mod (rules.json movement). */
const BASE_FT = 30;
const PER_SPEED_MOD_FT = 10;
/** The book has no minimum; 5 ft (one square) keeps a very slow character able to move. */
const MIN_FT = 5;

export function movement(speedMod: number): number {
  return Math.max(MIN_FT, BASE_FT + PER_SPEED_MOD_FT * speedMod);
}

/**
 * Movement with the load carried: Overloaded halves it (Basic Rules, Encumbrance), rounded
 * down to whole 5 ft squares, never below 5 ft.
 */
export function movementWithLoad(
  speedMod: number,
  encumbrance: EncumbranceTierName,
  bonus = 0,
): number {
  // Class feature bonuses (+10 ft) count before Overloaded halves the movement.
  const base = movement(speedMod) + bonus;
  if (encumbrance !== 'Overloaded') return base;
  return Math.max(MIN_FT, Math.floor(base / 2 / 5) * 5);
}
