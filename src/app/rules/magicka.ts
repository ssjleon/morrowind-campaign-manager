import { Modifier } from '../models';
import { attributeModifier } from './attribute-modifier';

/**
 * Base magicka, before percentage bonuses: Intelligence score + Intelligence mod at level 1,
 * and the same again for each later level (Basic Rules, Magicka). The book gives
 * "minimum 1" only for later levels; it is used for level 1 too, so a very low
 * Intelligence never gives a negative pool. `perLevelBonus` is a permanent class bonus per
 * level (Wizard Arcane Devotion: 2 × level), which "counts as part of your base pool".
 */
export function baseMagicka(intelligence: number, level = 1, perLevelBonus = 0): number {
  return level * (Math.max(1, intelligence + attributeModifier(intelligence)) + perLevelBonus);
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
