/**
 * What a scroll in the inventory does, without opening the Armory: each spell's school,
 * name, facts (level · cast time · duration · hit/save · damage or healing) and text, with
 * the scroll's save DC / spell attack and read DC. A homemade scroll describes its spells
 * as bound (scaledSpell(): the chosen dice and duration) with the maker's DC and attack.
 * Pure.
 */
import { Spell } from '../../../models';
import { CatalogEntry } from '../../../rules/catalog';
import { choiceText, scaledSpell } from '../../../rules/enchanting';
import { factText, spellFacts } from '../../../shared/spell-row/spell-facts';
import { damageLabel, spellDamageViews } from './spell-text';

export interface ScrollSpellView {
  name: string;
  school: string;
  facts: string[];
  /** A homemade scroll: the strength and duration it was written at ("2d6, 3 rounds"). */
  boundAt: string | null;
  description: string;
}

export interface ScrollView {
  spells: ScrollSpellView[];
  saveDC: number;
  spellAttack: number;
  readDC: number;
  homemade: boolean;
}

/** A rolled duration (e.g. "1d4 rounds"), which spellFacts() leaves out. */
function rolledDuration(spell: Spell): string | null {
  const d = spell.effectDuration;
  return d && 'dice' in d && !spell.durationTurns ? `${d.dice} rounds` : null;
}

export function scrollDetails(
  entry: CatalogEntry | undefined,
  spellsById: ReadonlyMap<string, Spell>,
): ScrollView | null {
  const scroll = entry?.scroll;
  if (!scroll) return null;
  const bound = scroll.spells
    ? scroll.spells.flatMap((choice) => {
        const spell = spellsById.get(choice.spellId);
        return spell
          ? [{ spell: scaledSpell(spell, choice), boundAt: choiceText(choice) || null }]
          : [];
      })
    : [spellsById.get(scroll.spellId)].flatMap((spell) =>
        spell ? [{ spell, boundAt: null }] : [],
      );
  return {
    spells: bound.map(({ spell, boundAt }) => {
      const facts = spellFacts(spell, spellDamageViews(spell).map(damageLabel), {
        hitBonus: spell.attack ? scroll.spellAttack : null,
        saveDC: spell.save || spell.id === 'lock' ? scroll.saveDC : null,
      }).map(factText);
      const rolled = rolledDuration(spell);
      return {
        name: spell.name,
        school: spell.school,
        facts: rolled ? [...facts.slice(0, 2), rolled, ...facts.slice(2)] : facts,
        boundAt,
        description: spell.description,
      };
    }),
    saveDC: scroll.saveDC,
    spellAttack: scroll.spellAttack,
    readDC: scroll.readDC,
    homemade: !!scroll.spells,
  };
}
