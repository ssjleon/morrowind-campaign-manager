import {
  Ammunition,
  ArmorPiece,
  ArmorSet,
  ArmorSlot,
  InventoryItem,
  Shield,
  Weapon,
} from '../models';
import { WornArmorPiece } from './armor-class';

/** The Armory data the inventory refers to (weapons.json and armor.json). */
export interface EquipmentData {
  weapons: readonly Weapon[];
  ammunition: readonly Ammunition[];
  armorSets: readonly ArmorSet[];
  shields: readonly Shield[];
}

/** How many pieces a slot takes: pauldrons and gauntlets come in pairs (armor.json slots). */
export const SLOT_COUNT: Record<ArmorSlot, number> = {
  cuirass: 1,
  helm: 1,
  pauldron: 2,
  gauntlet: 2,
  greaves: 1,
  boots: 1,
};

/** Both hands, shared by weapons and a shield. */
export const HANDS = 2;

export function findWeapon(data: EquipmentData, id: string): Weapon | undefined {
  return data.weapons.find((w) => w.id === id);
}

export function findShield(data: EquipmentData, id: string): Shield | undefined {
  return data.shields.find((s) => s.id === id);
}

/** An inventory armor item's piece: one piece of its set, in its slot. */
export function findArmorPiece(
  data: EquipmentData,
  armorSetId: string,
  slot: ArmorSlot,
): { set: ArmorSet; piece: ArmorPiece } | undefined {
  const set = data.armorSets.find((s) => s.id === armorSetId);
  const piece = set?.pieces.find((p) => p.slot === slot);
  return set && piece ? { set, piece } : undefined;
}

function isEquipped(item: InventoryItem): boolean {
  return 'equipped' in item && item.equipped;
}

/** The armor pieces worn, as armorClass() takes them (each pauldron is its own piece). */
export function wornPieces(items: readonly InventoryItem[], data: EquipmentData): WornArmorPiece[] {
  return items.flatMap((item) => {
    if (item.kind !== 'armor' || !item.equipped) return [];
    const found = findArmorPiece(data, item.armorSetId, item.slot);
    return found
      ? [{ slot: item.slot, type: found.set.type, armorPoints: found.piece.armorPoints }]
      : [];
  });
}

/** The shield held, if any. */
export function heldShield(items: readonly InventoryItem[], data: EquipmentData): Shield | null {
  for (const item of items) {
    if (item.kind === 'shield' && item.equipped) {
      const shield = findShield(data, item.shieldId);
      if (shield) return shield;
    }
  }
  return null;
}

/** Hands used by the equipped weapons and shield. */
export function handsInUse(items: readonly InventoryItem[], data: EquipmentData): number {
  return items.reduce((sum, item) => {
    if (!isEquipped(item)) return sum;
    if (item.kind === 'shield') return sum + 1;
    if (item.kind === 'weapon') return sum + (findWeapon(data, item.weaponId)?.hands ?? 1);
    return sum;
  }, 0);
}

function handsOf(item: InventoryItem, data: EquipmentData): number {
  if (item.kind === 'shield') return 1;
  if (item.kind === 'weapon') return findWeapon(data, item.weaponId)?.hands ?? 1;
  return 0;
}

/**
 * Why `item` can't be equipped now, or null if it can: each armor slot holds its count
 * of pieces, and weapons and a shield share two hands.
 */
export function equipProblem(
  items: readonly InventoryItem[],
  item: InventoryItem,
  data: EquipmentData,
): string | null {
  if (item.kind === 'armor') {
    const worn = items.filter(
      (i) => i.kind === 'armor' && i.equipped && i.slot === item.slot,
    ).length;
    if (worn >= SLOT_COUNT[item.slot]) {
      return SLOT_COUNT[item.slot] === 1
        ? `You already wear a ${item.slot}`
        : `You already wear two ${item.slot}s`;
    }
    return null;
  }
  if (item.kind === 'shield' && items.some((i) => i.kind === 'shield' && i.equipped)) {
    return 'You already hold a shield';
  }
  const needed = handsOf(item, data);
  if (needed > 0 && handsInUse(items, data) + needed > HANDS) {
    return needed === 2 ? 'Needs both hands free' : 'Your hands are full';
  }
  return null;
}

/** One inventory entry's total weight (quantity included); 0 if the data is missing. */
export function itemWeight(item: InventoryItem, data: EquipmentData): number {
  switch (item.kind) {
    case 'weapon':
      return (findWeapon(data, item.weaponId)?.weight ?? 0) * item.quantity;
    case 'armor':
      return findArmorPiece(data, item.armorSetId, item.slot)?.piece.weight ?? 0;
    case 'shield':
      return findShield(data, item.shieldId)?.weight ?? 0;
    case 'ammunition':
      return (data.ammunition.find((a) => a.id === item.ammunitionId)?.weight ?? 0) * item.quantity;
    case 'misc':
      return item.weight * item.quantity;
  }
}

/** Everything carried, worn or not, rounded to one decimal (arrows weigh 0.1). */
export function carriedWeight(items: readonly InventoryItem[], data: EquipmentData): number {
  return Math.round(items.reduce((sum, item) => sum + itemWeight(item, data), 0) * 10) / 10;
}
