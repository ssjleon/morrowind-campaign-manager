import { CharacterClass, Spell, SpellsData } from '../models';

/**
 * The spells a new character gets for free: the Spellbook's starting spells in the schools
 * the class is proficient in. Classes without magic schools get none.
 */
export function startingSpells(cls: CharacterClass, spells: SpellsData): Spell[] {
  return spells.startingSpells
    .filter((s) => cls.magicSchools.includes(s.school))
    .map((s) => spells.spells.find((spell) => spell.id === s.id))
    .filter((spell): spell is Spell => spell !== undefined);
}
