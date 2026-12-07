/**
 * Attribute modifier (Basic Rules, "Determining your attribute scores"):
 * (score - 10) / 2, rounded down. Scores range from 1 (-5) to 30 (+10).
 *
 * Math.floor rounds towards minus infinity, so a score of 9 gives -1 (not 0),
 * which matches the book's table.
 */
export function attributeModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}
