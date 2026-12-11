import { Modifier } from '../models';
import { attributeModifier } from './attribute-modifier';

/**
 * What one level adds to the base pool: that level's Intelligence score + Intelligence mod,
 * minimum 1 (Basic Rules, Magicka). The book gives "minimum 1" only for later levels; it is
 * used for level 1 too, so a very low Intelligence never gives a negative pool.
 */
export function levelMagicka(intelligence: number): number {
  return Math.max(1, intelligence + attributeModifier(intelligence));
}

/**
 * Base magicka, before percentage bonuses: each level adds the Intelligence score + mod the
 * character had AT THAT LEVEL (`intelligenceByLevel[0]` = level 1), so an Intelligence
 * increase at level 8 raises levels 8 and up only. `perLevelBonus` is a permanent class bonus
 * per level (Wizard Arcane Devotion: 2 × level), which "counts as part of your base pool".
 * A single number is level 1 (character creation).
 */
export function baseMagicka(
  intelligenceByLevel: number | readonly number[],
  perLevelBonus = 0,
): number {
  const levels =
    typeof intelligenceByLevel === 'number' ? [intelligenceByLevel] : intelligenceByLevel;
  return levels.reduce((sum, int) => sum + levelMagicka(int) + perLevelBonus, 0);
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
