/**
 * The modifier for an attribute score: floor((score - 10) / 2).
 * 10-11 gives 0, 12-13 gives +1, 8-9 gives -1, and so on.
 * Math.floor rounds towards minus infinity, so 9 gives -1 (not 0).
 */
export function attributeModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}
