/**
 * Versatile weapons (Armory): "Can be used in one or two hands. The damage in brackets is for
 * two hands." Pure.
 *
 * The choice is one TwoHandsEffect per weapon in the character's effects, only ever added by the
 * player. It ends when the weapon is unequipped, or when a shield or a second weapon needs the
 * hand (heldInTwoHands). The weapon stays a one-handed weapon for everything else: features,
 * the power attack's cost, proficiencies.
 */
import { InventoryItem, PlayEffect, TwoHandsEffect, Weapon, WithId } from '../models';
import { effectiveEquipment, GearInUse } from './bound';
import { CatalogIndex } from './catalog';
import { entryOf } from './equipment';
import { Proficiencies } from './proficiencies';

export const isTwoHands = (effect: PlayEffect): effect is TwoHandsEffect =>
  effect.target === 'twoHands';

/** Whether the weapon can be swung in two hands (longswords). */
export const isVersatile = (weapon: Weapon | null | undefined): weapon is Weapon =>
  !!weapon?.versatileDie && weapon.hands === 1;

/** Why a weapon can't be used in two hands with this gear, or null. */
export function otherHandTaken(inUse: readonly GearInUse[]): string | null {
  if (inUse.some((g) => g.entry.shield)) return 'Your other hand holds a shield';
  const weapons = inUse.filter((g) => g.entry.weapon && g.entry.category !== 'ammunition');
  return weapons.length > 1 ? 'Your other hand holds a second weapon' : null;
}

/** The weapon as it is used: the bigger die in two hands. */
export function inTwoHands(weapon: Weapon): Weapon {
  return { ...weapon, damageDie: weapon.versatileDie ?? weapon.damageDie };
}

export function withTwoHands(
  effects: readonly PlayEffect[],
  itemId: string,
  added: TwoHandsEffect | null,
): PlayEffect[] {
  const rest = effects.filter((e) => !(isTwoHands(e) && e.itemId === itemId));
  return added ? [...rest, added] : rest;
}

/**
 * The effects after the gear changed: weapons no longer equipped lose the choice, and so does
 * one whose other hand is now taken (`switched`: their names, to tell the player). A weapon a
 * bound one only sets aside keeps it. The same list comes back when nothing changes.
 */
export function settleTwoHands(
  effects: PlayEffect[],
  items: readonly WithId<InventoryItem>[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): { effects: PlayEffect[]; switched: string[] } {
  if (!effects.some(isTwoHands)) return { effects, switched: [] };
  const { inUse } = effectiveEquipment(items, effects, catalog, profs);
  const taken = otherHandTaken(inUse);
  const equipped = new Set([
    ...inUse.map((g) => g.item.id),
    ...items.filter((i) => i.equipped && isVersatile(entryOf(i, catalog)?.weapon)).map((i) => i.id),
  ]);
  const switched: string[] = [];
  const kept = effects.filter((e) => {
    if (!isTwoHands(e)) return true;
    if (!equipped.has(e.itemId)) return false;
    if (taken) switched.push(e.source);
    return !taken;
  });
  return kept.length === effects.length ? { effects, switched } : { effects: kept, switched };
}

/** "; Iron Longsword is back in one hand". */
export const switchedText = (names: readonly string[]): string =>
  names.map((n) => `; ${n} is back in one hand`).join('');
