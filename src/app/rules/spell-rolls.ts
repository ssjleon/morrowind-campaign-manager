import {
  AttributeId,
  FatigueBandName,
  RollPart,
  Spell,
  SpellDamage,
  SpellSchoolInfo,
} from '../models';
import { fatiguePart, racialSkillBonus, RollContext } from './checks';
import { DamageFormula, parseDice } from './dice-expression';
import { ATTRIBUTE_ABBR, withoutZeros } from './roll-parts';

/** The attribute of a spell's school (spells.json schools: Destruction → Willpower...). */
export function schoolAttribute(spell: Spell, schools: readonly SpellSchoolInfo[]): AttributeId {
  const school = schools.find((s) => s.name === spell.school);
  if (!school) throw new Error(`Unknown school ${spell.school}`);
  return school.attribute;
}

/**
 * Spell hit roll: d20 + the school's attribute mod + proficiency bonus (if proficient in
 * the school) + fatigue band mod + racial school bonus (Basic Rules, Spell Casting).
 */
export function spellHitParts(
  spell: Spell,
  attribute: AttributeId,
  ctx: RollContext,
  proficient: boolean,
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      { label: 'Prof', value: proficient ? ctx.proficiencyBonus : 0 },
      { label: 'Racial', value: racialSkillBonus(ctx.modifiers, spell.school) },
      fatiguePart(ctx.fatigueMod),
    ],
    [abbr],
  );
}

/**
 * Spell Save DC = 8 + proficiency bonus (if proficient in the school) + the school's
 * attribute mod (Basic Rules, Spell Casting). Racial school bonuses go to the hit roll only.
 */
export function spellSaveDCParts(
  attribute: AttributeId,
  attributeMod: number,
  proficiencyBonus: number,
  proficient: boolean,
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: 'Base', value: 8 },
      { label: 'Prof', value: proficient ? proficiencyBonus : 0 },
      { label: abbr, value: attributeMod },
    ],
    ['Base', abbr],
  );
}

/** A spell's damage roll: its dice as written, no attribute mod. */
export function spellDamage(damage: SpellDamage): DamageFormula {
  return { dice: parseDice(damage.dice), parts: [], minimum: damage.minimum };
}

/**
 * Why a spell can't be cast now, or null if it can. A collapsed character can't cast at
 * all (Basic Rules, Spell Casting); otherwise the cost must be paid in full.
 */
export function castProblem(
  currentMagicka: number,
  cost: number,
  band: FatigueBandName,
): string | null {
  if (band === 'Collapsed') return "Collapsed: you can't cast";
  if (currentMagicka < cost)
    return `Not enough magicka (needs ${cost}, you have ${currentMagicka})`;
  return null;
}
