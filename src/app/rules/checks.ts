import { AttributeId, EncumbranceTierName, Modifier, RollPart, Skill } from '../models';
import { ATTRIBUTE_ABBR, withoutZeros } from './roll-parts';

/** What every d20 bonus needs to know about the character right now. */
export interface RollContext {
  /** Attribute modifiers of the current (damaged / fortified) scores. */
  mods: Record<AttributeId, number>;
  proficiencyBonus: number;
  /**
   * The fatigue band modifier (fatigueBandModifier). null = Collapsed: the character can't
   * act, so attacks, spells and skill checks aren't offered; saves add nothing for it.
   */
  fatigueMod: number | null;
  encumbrance: EncumbranceTierName;
  /** Race and birthsign modifiers (raceModifiers() + the birthsign's list). */
  modifiers: Modifier[];
}

/**
 * Heavy and Overloaded encumbrance: -1 to Agility-based rolls (Basic Rules, Encumbrance).
 * (AC takes it inside armorClass().)
 */
export function encumbrancePart(
  attribute: AttributeId,
  encumbrance: EncumbranceTierName,
): RollPart {
  const heavy = encumbrance === 'Heavy' || encumbrance === 'Overloaded';
  return { label: 'Encumbrance', value: attribute === 'agility' && heavy ? -1 : 0 };
}

export function fatiguePart(fatigueMod: number | null): RollPart {
  return { label: 'Fatigue', value: fatigueMod ?? 0 };
}

/** The racial bonus for a skill, weapon skill or magic school, by its name (Skill.name). */
export function racialSkillBonus(modifiers: Modifier[], skillName: string): number {
  return modifiers.reduce(
    (sum, m) => (m.type === 'skill' && m.skill === skillName ? sum + m.value : sum),
    0,
  );
}

/** Of a skill's attributes, the one with the highest mod (Hand-to-hand: Str or Spd). */
export function bestAttribute(
  attributes: readonly AttributeId[],
  mods: Record<AttributeId, number>,
): AttributeId {
  return attributes.reduce((best, a) => (mods[a] > mods[best] ? a : best));
}

/**
 * An attribute check: d20 + the attribute's mod + fatigue band mod (+ the encumbrance
 * penalty for Agility).
 */
export function attributeCheckParts(
  attribute: AttributeId,
  ctx: RollContext,
  extra: readonly RollPart[] = [],
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      fatiguePart(ctx.fatigueMod),
      encumbrancePart(attribute, ctx.encumbrance),
      ...extra,
    ],
    [abbr],
  );
}

/**
 * A skill check. No book gives the general formula; this follows the attack roll and the
 * book's specific checks (Bargaining, Alchemy, Block): d20 + the skill's attribute mod
 * + proficiency bonus if proficient (doubled with expertise) + racial skill bonus
 * + fatigue band mod + encumbrance (Agility skills).
 */
export function skillCheckParts(
  skill: Skill,
  ctx: RollContext,
  training: { proficient: boolean; expertise: boolean },
  extra: readonly RollPart[] = [],
): RollPart[] {
  const attribute = bestAttribute(skill.attributes, ctx.mods);
  const abbr = ATTRIBUTE_ABBR[attribute];
  const prof = !training.proficient
    ? 0
    : training.expertise
      ? ctx.proficiencyBonus * 2
      : ctx.proficiencyBonus;
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      { label: training.expertise ? 'Expertise' : 'Prof', value: prof },
      { label: 'Racial', value: racialSkillBonus(ctx.modifiers, skill.name) },
      fatiguePart(ctx.fatigueMod),
      encumbrancePart(attribute, ctx.encumbrance),
      ...extra,
    ],
    [abbr],
  );
}

/**
 * A passive score (Basic Rules, Perception and Mercantile): 10 + the skill's attribute mod
 * + proficiency bonus if proficient (doubled with expertise) + other modifiers (the racial
 * skill bonus). Passive Perception uses Perception (Luck), Bargaining uses Mercantile
 * (Personality). Nothing is rolled, so the fatigue band and encumbrance don't apply.
 */
export function passiveParts(
  skill: Skill,
  ctx: RollContext,
  training: { proficient: boolean; expertise: boolean },
  extra: readonly RollPart[] = [],
): RollPart[] {
  const attribute = bestAttribute(skill.attributes, ctx.mods);
  const abbr = ATTRIBUTE_ABBR[attribute];
  const prof = !training.proficient
    ? 0
    : training.expertise
      ? ctx.proficiencyBonus * 2
      : ctx.proficiencyBonus;
  return withoutZeros(
    [
      { label: 'Base', value: 10 },
      { label: abbr, value: ctx.mods[attribute] },
      { label: training.expertise ? 'Expertise' : 'Prof', value: prof },
      { label: 'Racial', value: racialSkillBonus(ctx.modifiers, skill.name) },
      ...extra,
    ],
    ['Base', abbr],
  );
}

/**
 * A saving throw: d20 + the attribute's mod + proficiency bonus if proficient (the class's
 * favored attributes) + fatigue band mod (+ the encumbrance penalty for Agility).
 */
export function savingThrowParts(
  attribute: AttributeId,
  ctx: RollContext,
  proficient: boolean,
  extra: readonly RollPart[] = [],
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      { label: 'Prof', value: proficient ? ctx.proficiencyBonus : 0 },
      fatiguePart(ctx.fatigueMod),
      encumbrancePart(attribute, ctx.encumbrance),
      ...extra,
    ],
    [abbr],
  );
}

/** Initiative: d20 + Agility mod, nothing else (Basic Rules, Combat). */
export function initiativeParts(agilityMod: number): RollPart[] {
  return [{ label: 'Agi', value: agilityMod }];
}
