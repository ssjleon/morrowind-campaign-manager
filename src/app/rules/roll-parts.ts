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

/** A DC's breakdown with its total: "8 + Prof 3 + Agi 3 = 14". */
export function dcBreakdown(parts: readonly RollPart[]): string {
  const text = parts.map((p) => (p.label === 'Base' ? `${p.value}` : `${p.label} ${p.value}`));
  return `${text.join(' + ')} = ${sumParts(parts)}`;
}

/** A DC in a roll's result or a note: "Strength save: DC 14 (8 + Prof 3 + Agi 3)". */
export function dcSentence(dc: {
  label: string;
  value: number;
  parts: readonly RollPart[];
}): string {
  return `${dc.label}: DC ${dc.value} (${dcBreakdown(dc.parts).replace(/ = -?\d+$/, '')})`;
}

/** "an Agility save", "a Willpower save" (from "agility" or "Agility"). */
export function aSave(attribute: string): string {
  const name = attribute.charAt(0).toUpperCase() + attribute.slice(1);
  return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name} save`;
}

/**
 * A part list without the parts that add nothing, except those marked as always shown
 * (an attribute mod of 0 still tells the player which attribute was used).
 */
export function withoutZeros(parts: RollPart[], keep: readonly string[] = []): RollPart[] {
  return parts.filter((p) => p.value !== 0 || keep.includes(p.label));
}
