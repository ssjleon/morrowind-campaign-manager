/** "+2", "0", "-1": how modifiers and bonuses are written in the rulebooks. */
export function formatMod(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value > 0 ? `+${value}` : `${value}`;
}

/** "Strength +1, Speed -1"; "None" for an empty list. */
export function formatBonuses(bonuses: { name: string; value: number }[]): string {
  return bonuses.length ? bonuses.map((b) => `${b.name} ${formatMod(b.value)}`).join(', ') : 'None';
}
