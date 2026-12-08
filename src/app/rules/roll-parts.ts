import { AttributeId, RollPart } from '../models';

/** Short attribute labels for roll breakdowns (as in skills.json). */
export const ATTRIBUTE_ABBR: Record<AttributeId, string> = {
  strength: 'Str',
  intelligence: 'Int',
  willpower: 'Wil',
  agility: 'Agi',
  speed: 'Spd',
  endurance: 'End',
  personality: 'Per',
  luck: 'Lck',
};

/** The total of a breakdown's parts. */
export function sumParts(parts: readonly RollPart[]): number {
  return parts.reduce((sum, p) => sum + p.value, 0);
}

/** A bonus as shown on a button: "+5", "+0", "-1". */
export function formatBonus(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

/** The parts as text, each labelled: "Str 3 + Prof 2 + Fatigue -1". */
export function formatParts(parts: readonly RollPart[]): string {
  return parts.map((p) => `${p.label} ${p.value}`).join(' + ');
}

/**
 * A part list without the parts that add nothing, except those marked as always shown
 * (an attribute mod of 0 still tells the player which attribute was used).
 */
export function withoutZeros(parts: RollPart[], keep: readonly string[] = []): RollPart[] {
  return parts.filter((p) => p.value !== 0 || keep.includes(p.label));
}
