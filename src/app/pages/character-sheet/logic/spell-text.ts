/** How spell damage is labelled, and the numbers of a spell cast from a scroll. Pure. */
import { RollPart, Spell, SpellDamage } from '../../../models';
import { CatalogScroll } from '../../../rules/catalog';
import { formatDamage } from '../../../rules/dice-expression';
import { spellDamage } from '../../../rules/spell-rolls';
import { SpellDamageView } from './derive';

const DAMAGE_TYPE: Record<SpellDamage['type'], string> = {
  fire: 'fire',
  frost: 'frost',
  shock: 'shock',
  poison: 'poison',
  health: 'health',
  magic: 'magic',
  fatigue: 'fatigue',
  magicka: 'magicka',
  damageAttribute: 'attribute damage',
  drainAttribute: 'attribute drain',
};

/** "1d12 fire", "1d4 Strength drain", plus the spell's own note. */
export function damageLabel(d: SpellDamageView): string {
  const type =
    d.damage.attribute &&
    (d.damage.type === 'damageAttribute' || d.damage.type === 'drainAttribute')
      ? `${d.damage.attribute} ${d.damage.type === 'damageAttribute' ? 'damage' : 'drain'}`
      : DAMAGE_TYPE[d.damage.type];
  return [d.text, type, d.damage.note ? `(${d.damage.note})` : ''].filter(Boolean).join(' ');
}

export function spellDamageViews(spell: Spell): SpellDamageView[] {
  return spell.damage.map((d) => {
    const formula = spellDamage(d);
    return { damage: d, formula, text: formatDamage(formula) };
  });
}

/**
 * A spell cast from a scroll uses the scroll's numbers, not the reader's (Armory,
 * Scrolls): spell attack +5 and save DC 13 for bought and found scrolls.
 */
export function scrollCast(
  spell: Spell,
  scroll: CatalogScroll,
): { hitParts: RollPart[] | null; saveDC: number | null; damage: SpellDamageView[] } {
  return {
    hitParts: spell.attack ? [{ label: 'Scroll', value: scroll.spellAttack }] : null,
    saveDC: spell.save ? scroll.saveDC : null,
    damage: spellDamageViews(spell),
  };
}
