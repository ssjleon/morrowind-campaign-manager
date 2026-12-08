/** How inventory entries are shown: names, details and groups. Pure. */
import { InventoryItem } from '../../../models';
import {
  EquipmentData,
  findArmorPiece,
  findShield,
  findWeapon,
  itemWeight,
} from '../../../rules/equipment';

/** The item's display name; a clear placeholder when the data no longer has it. */
export function itemName(item: InventoryItem, data: EquipmentData): string {
  switch (item.kind) {
    case 'weapon':
      return findWeapon(data, item.weaponId)?.name ?? 'Unknown weapon';
    case 'armor':
      return findArmorPiece(data, item.armorSetId, item.slot)?.piece.name ?? 'Unknown armor';
    case 'shield':
      return findShield(data, item.shieldId)?.name ?? 'Unknown shield';
    case 'ammunition':
      return data.ammunition.find((a) => a.id === item.ammunitionId)?.name ?? 'Unknown ammunition';
    case 'misc':
      return item.name;
  }
}

/** A short line under the name: what the item does. */
export function itemDetail(item: InventoryItem, data: EquipmentData): string {
  switch (item.kind) {
    case 'weapon': {
      const w = findWeapon(data, item.weaponId);
      if (!w) return '';
      const damage = w.materialBonus ? `${w.damageDie} + ${w.materialBonus}` : w.damageDie;
      return [w.skill, damage, w.hands === 2 ? 'two-handed' : 'one-handed', ...w.properties].join(
        ' · ',
      );
    }
    case 'armor': {
      const found = findArmorPiece(data, item.armorSetId, item.slot);
      return found ? `${found.set.type} · ${found.piece.armorPoints} armor points` : '';
    }
    case 'shield': {
      const s = findShield(data, item.shieldId);
      return s ? `${s.type} shield · +${s.ac} AC` : '';
    }
    case 'ammunition':
      return data.ammunition.find((a) => a.id === item.ammunitionId)?.damageBonus ?? '';
    case 'misc':
      return item.notes ?? '';
  }
}

export function itemQuantity(item: InventoryItem): number {
  return 'quantity' in item ? item.quantity : 1;
}

export function canEquip(item: InventoryItem): boolean {
  return item.kind === 'weapon' || item.kind === 'armor' || item.kind === 'shield';
}

export function isEquipped(item: InventoryItem): boolean {
  return 'equipped' in item && item.equipped;
}

/** Total weight with one decimal at most. */
export function weightText(item: InventoryItem, data: EquipmentData): string {
  return String(Math.round(itemWeight(item, data) * 10) / 10);
}
