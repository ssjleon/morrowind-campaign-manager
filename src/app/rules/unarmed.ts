import { AttributeId, Weapon } from '../models';
import { handToHandAttribute } from './attacks';

/** A racial unarmed attack (Argonian Bite: 1d6 + Str; Khajiit Claws: 2d6 + Spd). */
export interface RacialUnarmedAttack {
  label: string;
  dice: string;
  attribute: AttributeId;
}

/** The item id of an unarmed attack row on the sheet (it has no inventory document). */
export const UNARMED_ID = 'unarmed';

function unarmed(
  id: string,
  name: string,
  dice: string,
  flat: number,
  damageAttribute: AttributeId,
): Weapon {
  return {
    id,
    name,
    type: 'Unarmed',
    material: '',
    skill: 'Hand-to-hand',
    damageDie: dice,
    materialBonus: flat,
    versatileDie: null,
    hands: 1,
    properties: [],
    silverGrade: false,
    range: null,
    damageAttribute,
    weight: 0,
    durability: null,
    price: 0,
    source: 'Morrowind',
    priceAdjusted: false,
  };
}

/**
 * The unarmed attacks of a character, as weapons the attack rules understand (skill
 * Hand-to-hand: hit with the higher of Str and Spd, Prof with the Hand-to-hand proficiency).
 * - The unarmed strike: the Monk's Martial Arts die + the Hand-to-hand attribute mod; anyone
 *   else 1 + that mod (decided with the player: the Basic Rules give no die).
 * - Racial attacks (Bite, Claws) with their own dice and attribute.
 */
export function unarmedStrikes(
  mods: Record<AttributeId, number>,
  martialArtsDie: string | null,
  racial: readonly RacialUnarmedAttack[],
): Weapon[] {
  const attribute = handToHandAttribute(mods);
  return [
    martialArtsDie
      ? unarmed(UNARMED_ID, 'Unarmed strike (Martial Arts)', martialArtsDie, 0, attribute)
      : unarmed(UNARMED_ID, 'Unarmed strike', '0d1', 1, attribute),
    ...racial.map((r) =>
      unarmed(`${UNARMED_ID}:${r.label.toLowerCase()}`, r.label, r.dice, 0, r.attribute),
    ),
  ];
}

export function isUnarmed(weapon: Pick<Weapon, 'skill'>): boolean {
  return weapon.skill === 'Hand-to-hand';
}
