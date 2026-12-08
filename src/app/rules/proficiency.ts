/**
 * Proficiency bonus by level: +2 at level 1, +1 more at levels 5, 9, 13 and 17
 * (Basic Rules, "Proficiency Bonus"; rules.json proficiencyBonus).
 */
export function proficiencyBonus(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    throw new RangeError(`proficiencyBonus: level must be 1-20, got ${level}`);
  }
  return 2 + Math.floor((level - 1) / 4);
}
