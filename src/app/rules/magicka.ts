import { Modifier } from '../models';
import { attributeModifier } from './attributes';

/**
 * Base magicka pool, before percentage bonuses (Basic Rules, "Derived Attributes"):
 * - Level 1: Intelligence score + Intelligence mod, at least 0 (house rule: never
 *   negative). The mod has no minimum here, so Int 8 (mod -1) gives 7.
 * - Each level after: add Intelligence score + Intelligence mod, where the mod counts as
 *   at least 1 (so Int 10, mod 0, adds 11).
 *
 * `intelligenceByLevel` holds the Intelligence score at each level, index 0 being level 1,
 * including any Attribute Score Improvement taken at that level. Each level uses its own
 * score, so raising Intelligence later does not change magicka already gained.
 *
 * Permanent class bonuses to magicka also count as base pool: add them to this result
 * before calling maxMagicka().
 */
export function baseMagicka(intelligenceByLevel: readonly number[]): number {
  if (intelligenceByLevel.length === 0) {
    throw new RangeError('baseMagicka: a character has at least one level');
  }

  const [level1, ...later] = intelligenceByLevel;
  let pool = Math.max(0, level1 + attributeModifier(level1));

  for (const intelligence of later) {
    pool += intelligence + Math.max(1, attributeModifier(intelligence));
  }

  return pool;
}

/** Sum of every magickaPercent modifier in the list, e.g. 150 + 50 = 200. */
export function magickaPercentTotal(modifiers: readonly Modifier[]): number {
  let total = 0;
  for (const modifier of modifiers) {
    if (modifier.type === 'magickaPercent') total += modifier.value;
  }
  return total;
}

/**
 * Maximum magicka: the base pool with all percentage bonuses (race, birthsign...) added
 * together and applied once, rounded down:
 *   floor(basePool × (1 + sum of percents / 100))
 * They never stack on each other: High Elf (+150%) and The Mage (+50%) make +200%, so a
 * base of 20 becomes 60, not 20 × 2.5 × 1.5 = 75.
 *
 * `modifiers` is the combined race and birthsign list; other modifier types are ignored.
 * Temporary Fortify Magicka is not included: the book adds it after the percentages.
 */
export function maxMagicka(basePool: number, modifiers: readonly Modifier[]): number {
  // Integer arithmetic first (pool × (100 + percent)), then one division, so that
  // floating-point error cannot push an exact result like 60 down to 59.
  return Math.floor((basePool * (100 + magickaPercentTotal(modifiers))) / 100);
}
