import { Modifier } from '../models';
import { attributeModifier } from './attribute-modifier';

/**
 * Level 1 base magicka: Intelligence score + Intelligence mod, before percentage bonuses.
 * The book gives "minimum 1" only for later levels; it is used here too, so a very low
 * Intelligence never gives a negative pool.
 */
export function baseMagicka(intelligence: number): number {
  return Math.max(1, intelligence + attributeModifier(intelligence));
}

/** All magickaPercent modifiers (race and birthsign) added together. */
export function magickaPercent(modifiers: Modifier[]): number {
  return modifiers.reduce((sum, m) => (m.type === 'magickaPercent' ? sum + m.value : sum), 0);
}

/**
 * Max magicka: the percentages are added together and applied once to the base pool,
 * base × (1 + sum / 100), rounded down. High Elf (+150%) with The Mage (+50%): 20 → 60.
 */
export function maxMagicka(base: number, modifiers: Modifier[]): number {
  return Math.floor((base * (100 + magickaPercent(modifiers))) / 100);
}
