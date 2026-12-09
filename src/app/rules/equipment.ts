/**
 * What a character wears and carries, worked out from the inventory and the Armory
 * catalog: the armor pieces worn (for AC), the shield held, hands in use, what can be
 * equipped, and the weight carried. Pure.
 */
import { ArmorSlot, ClothingSlot, InventoryItem } from '../models';
import { WornArmorPiece } from './armor-class';
import { CatalogEntry, CatalogIndex } from './catalog';

/** How many pieces a slot takes: pauldrons and gauntlets come in pairs (armor.json slots). */
export const SLOT_COUNT: Record<ArmorSlot, number> = {
  cuirass: 1,
  helm: 1,
  pauldron: 2,
  gauntlet: 2,
  greaves: 1,
  boots: 1,
};

/**
 * What you can wear (Armory, Enchanted Clothing and Jewelry): one amulet, two rings, one
 * belt, one robe, one shirt, one pair of pants or a skirt, one pair of shoes and gloves.
 * Pants and a skirt share one place.
 */
const CLOTHING_PLACE: Record<ClothingSlot, string> = {
  amulet: 'amulet',
  ring: 'ring',
  belt: 'belt',
  robe: 'robe',
  shirt: 'shirt',
  pants: 'legs',
  skirt: 'legs',
  shoes: 'shoes',
  gloves: 'gloves',
};
const PLACE_COUNT: Record<string, number> = { ring: 2 };
const PLACE_TAKEN: Record<string, string> = {
  amulet: 'You already wear an amulet',
  ring: 'You already wear two rings',
  belt: 'You already wear a belt',
  robe: 'You already wear a robe',
  shirt: 'You already wear a shirt',
  legs: 'You already wear pants or a skirt',
  shoes: 'You already wear shoes',
  gloves: 'You already wear gloves',
};

/** Both hands, shared by weapons and a shield. */
export const HANDS = 2;

export function entryOf(item: InventoryItem, catalog: CatalogIndex): CatalogEntry | undefined {
  return catalog.get(item.catalogId);
}

/** Whether the entry can be worn or held at all. */
export function canEquip(entry: CatalogEntry | undefined): boolean {
  return !!entry && !!(entry.weapon || entry.armor || entry.shield || entry.clothingSlot);
}

function equipped(
  items: readonly InventoryItem[],
  catalog: CatalogIndex,
): { item: InventoryItem; entry: CatalogEntry }[] {
  return items.flatMap((item) => {
    const entry = item.equipped ? entryOf(item, catalog) : undefined;
    return entry ? [{ item, entry }] : [];
  });
}

/**
 * The armor pieces worn, as armorClass() takes them: each pauldron or gauntlet is its own
 * piece, and a pair of gauntlets in one item counts as two. Pieces that aren't armor
 * (a cloth bracer) give nothing.
 */
export function wornPieces(
  items: readonly InventoryItem[],
  catalog: CatalogIndex,
): WornArmorPiece[] {
  return equipped(items, catalog).flatMap(({ entry }) => {
    const a = entry.armor;
    if (!a || !a.type) return [];
    return Array.from({ length: a.pieces }, () => ({
      slot: a.slot,
      type: a.type!,
      armorPoints: a.armorPoints,
    }));
  });
}

/** The shield held, if any. */
export function heldShield(
  items: readonly InventoryItem[],
  catalog: CatalogIndex,
): CatalogEntry | null {
  return equipped(items, catalog).find(({ entry }) => entry.shield)?.entry ?? null;
}

function handsOf(entry: CatalogEntry): number {
  if (entry.shield) return 1;
  return entry.weapon?.hands ?? 0;
}

/** Hands used by the equipped weapons and shield. */
export function handsInUse(items: readonly InventoryItem[], catalog: CatalogIndex): number {
  return equipped(items, catalog).reduce((sum, { entry }) => sum + handsOf(entry), 0);
}

function armorInSlot(items: readonly InventoryItem[], catalog: CatalogIndex, slot: ArmorSlot) {
  return equipped(items, catalog).reduce(
    (sum, { entry }) => sum + (entry.armor?.slot === slot ? entry.armor.pieces : 0),
    0,
  );
}

function wearsClothing(items: readonly InventoryItem[], catalog: CatalogIndex, slot: ClothingSlot) {
  return equipped(items, catalog).some(({ entry }) => entry.clothingSlot === slot);
}

/**
 * Why `item` can't be equipped now, or null if it can: each armor slot holds its count
 * of pieces, clothing has its own places (gloves never under gauntlets, shoes never under
 * boots; pants are fine under greaves), and weapons and a shield share two hands.
 */
export function equipProblem(
  items: readonly InventoryItem[],
  item: InventoryItem,
  catalog: CatalogIndex,
): string | null {
  const entry = entryOf(item, catalog);
  if (!entry || !canEquip(entry)) return "This can't be worn or held";
  const others = items.filter((i) => i !== item);

  if (entry.armor) {
    const { slot, pieces } = entry.armor;
    const worn = armorInSlot(others, catalog, slot);
    if (worn + pieces > SLOT_COUNT[slot]) {
      if (pieces === 2) return `Needs both ${slot} places free`;
      return SLOT_COUNT[slot] === 1
        ? `You already wear ${slot === 'greaves' || slot === 'boots' ? '' : 'a '}${slot}`
        : `You already wear two ${slot}s`;
    }
    if (slot === 'gauntlet' && wearsClothing(others, catalog, 'gloves')) {
      return "Gauntlets don't go over gloves: take the gloves off first";
    }
    if (slot === 'boots' && wearsClothing(others, catalog, 'shoes')) {
      return "Boots don't go over shoes: take the shoes off first";
    }
    return null;
  }

  if (entry.clothingSlot) {
    const place = CLOTHING_PLACE[entry.clothingSlot];
    const worn = equipped(others, catalog).filter(
      ({ entry: e }) => e.clothingSlot && CLOTHING_PLACE[e.clothingSlot] === place,
    ).length;
    if (worn >= (PLACE_COUNT[place] ?? 1)) return PLACE_TAKEN[place];
    if (entry.clothingSlot === 'gloves' && armorInSlot(others, catalog, 'gauntlet') > 0) {
      return "Gloves can't be worn under gauntlets";
    }
    if (entry.clothingSlot === 'shoes' && armorInSlot(others, catalog, 'boots') > 0) {
      return "Shoes can't be worn under boots";
    }
    return null;
  }

  if (entry.shield && equipped(others, catalog).some(({ entry: e }) => e.shield)) {
    return 'You already hold a shield';
  }
  const needed = handsOf(entry);
  if (needed > 0 && handsInUse(others, catalog) + needed > HANDS) {
    return needed === 2 ? 'Needs both hands free' : 'Your hands are full';
  }
  return null;
}

/** One inventory entry's total weight (quantity included); 0 when unknown. */
export function itemWeight(item: InventoryItem, catalog: CatalogIndex): number {
  return (entryOf(item, catalog)?.weight ?? 0) * item.quantity;
}

/** Everything carried, worn or not, rounded to one decimal (arrows weigh 0.1). */
export function carriedWeight(items: readonly InventoryItem[], catalog: CatalogIndex): number {
  return Math.round(items.reduce((sum, item) => sum + itemWeight(item, catalog), 0) * 10) / 10;
}
