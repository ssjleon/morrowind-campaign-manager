import { AttributeId, RollPart, Weapon, WeaponProficiency, WeaponSkill } from '../models';
import { encumbrancePart, fatiguePart, racialSkillBonus, RollContext } from './checks';
import { DamageFormula, parseDice } from './dice-expression';
import { ATTRIBUTE_ABBR, withoutZeros } from './roll-parts';

/** The attribute a weapon skill uses to hit (Armory, "Attacking"). */
export const HIT_ATTRIBUTE: Record<WeaponSkill, AttributeId> = {
  'Long Blade': 'strength',
  Axe: 'strength',
  'Blunt Weapon': 'strength',
  'Short Blade': 'speed',
  Spear: 'endurance',
  Marksman: 'agility',
  // Hand-to-hand uses the higher of Strength and Speed (`hitAttribute`).
  'Hand-to-hand': 'strength',
};

/** Hand-to-hand: Strength or Speed, whichever mod is higher (Basic Rules, Skills). */
export function handToHandAttribute(mods: Record<AttributeId, number>): AttributeId {
  return mods.speed > mods.strength ? 'speed' : 'strength';
}

/** The attribute a weapon (or unarmed strike) hits with. */
export function hitAttribute(weapon: Weapon, mods: Record<AttributeId, number>): AttributeId {
  return weapon.skill === 'Hand-to-hand' ? handToHandAttribute(mods) : HIT_ATTRIBUTE[weapon.skill];
}

/** Thrown weapons and bows: everything in the Marksman skill. */
export function isRanged(weapon: Weapon): boolean {
  return weapon.skill === 'Marksman';
}

/** Whether the class's weapon proficiencies cover this weapon (Monk: one-handed Blunt only...). */
export function isProficientWith(
  weapon: Weapon,
  proficiencies: readonly WeaponProficiency[],
): boolean {
  return proficiencies.some(
    (p) =>
      p.skill === weapon.skill &&
      (p.only === undefined ||
        (p.only === 'thrown' && weapon.properties.includes('Thrown')) ||
        (p.only === 'oneHanded' && weapon.hands === 1)),
  );
}

/** The attribute added to damage: the weapon's own (bows) or its skill's hit attribute. */
export function damageAttribute(weapon: Weapon): AttributeId {
  return weapon.damageAttribute ?? HIT_ATTRIBUTE[weapon.skill];
}

export interface AttackContext extends RollContext {
  weaponProficiencies: readonly WeaponProficiency[];
  /** The Warrior birthsign's Warwyrd value; null for other signs. */
  warwyrd: number | null;
}

/**
 * Weapon hit roll: d20 + the skill's attribute mod + proficiency bonus (if proficient)
 * + racial weapon bonus + fatigue band mod (Armory, "Attacking"), + the Warwyrd on melee
 * weapons (Basic Rules, The Warrior), + the encumbrance penalty for Agility (Marksman).
 */
export function weaponHitParts(
  weapon: Weapon,
  ctx: AttackContext,
  extra: readonly RollPart[] = [],
): RollPart[] {
  const attribute = hitAttribute(weapon, ctx.mods);
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      {
        label: 'Prof',
        value: isProficientWith(weapon, ctx.weaponProficiencies) ? ctx.proficiencyBonus : 0,
      },
      { label: 'Racial', value: racialSkillBonus(ctx.modifiers, weapon.skill) },
      fatiguePart(ctx.fatigueMod),
      encumbrancePart(attribute, ctx.encumbrance),
      { label: 'Warwyrd', value: !isRanged(weapon) && ctx.warwyrd ? ctx.warwyrd : 0 },
      ...extra,
    ],
    [abbr],
  );
}

/**
 * Weapon damage: the weapon's die + material bonus + the attribute mod the weapon uses
 * (Armory). Racial bonuses add to hit only.
 */
export function weaponDamage(
  weapon: Weapon,
  mods: Record<AttributeId, number>,
  extra: readonly RollPart[] = [],
): DamageFormula {
  const attribute = damageAttribute(weapon);
  return {
    dice: parseDice(weapon.damageDie),
    parts: withoutZeros(
      [
        // Unarmed strikes without a die: a flat 1 (decided with the player).
        {
          label: weapon.skill === 'Hand-to-hand' ? 'Unarmed' : 'Material',
          value: weapon.materialBonus,
        },
        { label: ATTRIBUTE_ABBR[attribute], value: mods[attribute] },
        ...extra,
      ],
      [ATTRIBUTE_ABBR[attribute]],
    ),
  };
}

/** The lowest natural roll that is a critical hit: 19 for Keen weapons, else 20. */
export function critMin(weapon: Weapon): number {
  return weapon.properties.includes('Keen') ? 19 : 20;
}
