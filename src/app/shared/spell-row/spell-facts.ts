/** The quiet second line of a spell row. Pure (tested without Angular). */
import { Spell } from '../../models';

/** What the sheet knows about the caster; the Spellbook has none of it. */
export interface SpellCombat {
  /** The caster's spell attack bonus, when the spell makes a hit roll. */
  hitBonus?: number | null;
  /** The caster's spell save DC, when the spell allows a save. */
  saveDC?: number | null;
}

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Level · cast time · duration · hit/save · damage, e.g.
 * ["Novice", "1 action", "Ranged spell attack", "1d12 fire"] in the Spellbook, or
 * ["Novice", "1 action", "Hit +5", "1d12 fire"] on the sheet. `damage` is already labelled
 * ("1d12 fire", see damageLabel()).
 */
export function spellFacts(
  spell: Spell,
  damage: readonly string[],
  combat?: SpellCombat,
): string[] {
  const facts: string[] = [spell.level, spell.castTime];
  if (spell.durationTurns) {
    facts.push(`${spell.durationTurns} round${spell.durationTurns === 1 ? '' : 's'}`);
  }
  if (spell.attack) {
    facts.push(
      combat?.hitBonus != null
        ? `Hit ${signed(combat.hitBonus)}`
        : `${spell.attack === 'melee' ? 'Melee' : 'Ranged'} spell attack`,
    );
  }
  if (spell.save) {
    const save = `${capitalized(spell.save)} save`;
    facts.push(combat?.saveDC != null ? `${save} DC ${combat.saveDC}` : save);
  }
  return [...facts, ...damage];
}

/** The class that colours a row or heading by school: "school-destruction". */
export function schoolClass(school: string): string {
  return `school-${school.toLowerCase()}`;
}
