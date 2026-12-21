/**
 * Selling items. The books only price brewed potions (Armory, "Selling what you brew"): a
 * brew is worth the bought potion of its quality, merchants pay half, and half again (a
 * quarter) for poisons and potions with harmful side effects. Decided with the player: every
 * other item sells for half its list price the same way, and Trader's Eye ("sell for 10%
 * more") adds its percentage. The total is rounded down. Pure.
 */
import { InventoryItem, PotionQuality } from '../models';
import { CatalogEntry, CatalogIndex } from './catalog';
import { PriceDiscount } from './features';

/** Bought potions' prices by quality (Armory, Potions): what a brew is worth. */
export const POTION_PRICES: Readonly<Record<PotionQuality, number>> = {
  Bargain: 5,
  Cheap: 15,
  Standard: 35,
  Quality: 80,
  Exclusive: 175,
};

/**
 * What one item is worth before selling: its list price; a brew by its quality; a
 * player-made enchanted item or scroll the price of the item it was made from. Null when it
 * has no price.
 */
export function listPrice(
  entry: CatalogEntry,
  item: Pick<InventoryItem, 'catalogId' | 'brew' | 'customEnchantment' | 'custom'>,
  catalog: CatalogIndex,
): number | null {
  if (item.brew) return POTION_PRICES[item.brew.quality];
  // The DM's own price, also after the player enchanted the item.
  if (item.custom) return item.custom.price;
  if (item.customEnchantment) return catalog.get(item.catalogId)?.price ?? null;
  return entry.price;
}

/** Poisons and potions with harmful effects fetch a quarter, everything else half. */
export function sellShare(entry: CatalogEntry): 2 | 4 {
  const harmful = entry.potion?.poison || entry.potion?.effects.some((e) => e.harmful);
  return harmful ? 4 : 2;
}

/** Gold for `quantity` of an item: share of the price, Trader's Eye, rounded down. */
export function sellTotal(
  entry: CatalogEntry,
  price: number,
  quantity: number,
  bonus: PriceDiscount | null = null,
): number {
  return Math.floor((price * quantity * (100 + (bonus?.percent ?? 0))) / (100 * sellShare(entry)));
}
