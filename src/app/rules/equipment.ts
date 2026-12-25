/**
 * What a character wears and carries, worked out from the inventory and the Armory
 * catalog: the armor pieces worn (for AC), the shield held, hands in use, what can be
 * equipped, and the weight carried. Pure.
 */
import { ArmorSlot, ClothingSlot, InventoryItem } from '../models';
import { WornArmorPiece } from './armor-class';
import { isProficientWith } from './attacks';
import { CatalogEntry, CatalogIndex } from './catalog';
import { durabilityOf, isBroken } from './durability';
import { customKey } from './enchanting';
import { Proficiencies } from './proficiencies';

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

/**
 * The catalog entry an inventory item shows and works as. A player-made item (custom name
 * and enchantment) has its own entry (rules/custom-items.ts withCustomEntries), keyed by its
 * document id; without one (spells not loaded yet) it falls back to the base item.
 */
export function entryOf(
  item: InventoryItem & { id?: string },
  catalog: CatalogIndex,
): CatalogEntry | undefined {
  if ((item.customEnchantment || item.brew || item.custom) && item.id) {
    const custom = catalog.get(customKey(item.id));
    if (custom) return custom;
  }
  return catalog.get(item.catalogId);
}

/** Whether the entry can be worn or held at all. */
export function canEquip(entry: CatalogEntry | undefined): boolean {
  return !!entry && !!(entry.weapon || entry.armor || entry.shield || entry.clothingSlot);
}

/** What Argonians and Khajiit can't wear about this item, or null. */
function beastRefused(entry: CatalogEntry): string | null {
  if (entry.armor?.slot === 'boots') return 'boots';
  if (entry.clothingSlot === 'shoes') return 'shoes';
  return entry.armor?.slot === 'helm' && !entry.armor.open ? 'closed helmets' : null;
}

/**
 * Why the character can't use this item at all, or null. Basic Rules: you can only wear
 * armor of your class's armor skills and use weapons of its weapon skills; shields need
 * Block (Classes: "Proficiency lets you use shields") and, as decided, the shield's armor
 * type too. Argonians and Khajiit can't wear boots, shoes or closed helmets (Basic Rules).
 * Everything else is fine. The item can still be carried.
 */
export function usableProblem(entry: CatalogEntry, profs: Proficiencies): string | null {
  if (profs.beast) {
    const refused = beastRefused(entry);
    if (refused) return `Argonians and Khajiit can't wear ${refused}`;
  }
  const type = entry.armor?.type;
  if (type && !profs.armor.includes(type)) return `Your class can't wear ${type} armor`;
  if (entry.shield) {
    if (!profs.block) return "You aren't trained in Block, so you can't use shields";
    if (!profs.armor.includes(entry.shield.type)) {
      return `Your class can't use ${entry.shield.type} shields`;
    }
  }
  const weapon = entry.weapon;
  if (weapon && !isProficientWith(weapon, profs.weapons)) {
    const partly = profs.weapons.find((p) => p.skill === weapon.skill && p.only);
    if (partly) {
      const which = partly.only === 'thrown' ? 'thrown' : 'one-handed';
      return `Your class can only use ${which} ${weapon.skill} weapons`;
    }
    return `Your class can't use ${weapon.skill} weapons`;
  }
  return null;
}

/**
 * The equipped items with their entries. With `profs`, only those the character can use:
 * what they can't use (an older character's gear) gives nothing. A broken item never counts.
 */
export function equippedEntries<T extends InventoryItem>(
  items: readonly T[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): { item: T; entry: CatalogEntry }[] {
  return items.flatMap((item) => {
    const entry = item.equipped ? entryOf(item, catalog) : undefined;
    if (!entry || isBroken(entry, item) || (profs && usableProblem(entry, profs))) return [];
    return [{ item, entry }];
  });
}
const equipped = equippedEntries;

/**
 * The armor pieces worn, as armorClass() takes them: each pauldron or gauntlet is its own
 * piece, and a pair of gauntlets in one item counts as two. Pieces that aren't armor
 * (a cloth bracer) give nothing.
 */
export function wornPieces(
  items: readonly InventoryItem[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): WornArmorPiece[] {
  return piecesOf(equipped(items, catalog, profs));
}

/** wornPieces() of a list already worked out (rules/bound.ts). */
export function piecesOf(
  gear: readonly { item: InventoryItem; entry: CatalogEntry }[],
): WornArmorPiece[] {
  return gear.flatMap(({ item, entry }) => {
    const a = entry.armor;
    if (!a || !a.type) return [];
    const durability = durabilityOf(entry, item);
    return Array.from({ length: a.pieces }, () => ({
      slot: a.slot,
      type: a.type!,
      armorPoints: a.armorPoints,
      name: entry.name,
      durability,
    }));
  });
}

/** The shield held, if any. */
export function heldShield(
  items: readonly InventoryItem[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): CatalogEntry | null {
  return equipped(items, catalog, profs).find(({ entry }) => entry.shield)?.entry ?? null;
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
  profs?: Proficiencies,
): string | null {
  const entry = entryOf(item, catalog);
  if (!entry || !canEquip(entry)) return "This can't be worn or held";
  if (isBroken(entry, item)) return 'Broken: repair it first';
  const unusable = profs ? usableProblem(entry, profs) : null;
  if (unusable) return unusable;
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
