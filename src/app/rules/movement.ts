/** Movement in feet: 30 + 10 × Speed mod (rules.json movement). */
const BASE_FT = 30;
const PER_SPEED_MOD_FT = 10;
/** The book has no minimum; 5 ft (one square) keeps a very slow character able to move. */
const MIN_FT = 5;

export function movement(speedMod: number): number {
  return Math.max(MIN_FT, BASE_FT + PER_SPEED_MOD_FT * speedMod);
}
