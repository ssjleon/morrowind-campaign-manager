/**
 * A character's inventory, stored in the Firestore subcollection
 * characters/{characterId}/inventory, one document per entry.
 *
 * It is kept out of the character document so the campaign's DM can add or remove
 * items without having write access to the player's choices.
 *
 * Only choices are stored: which catalog item it is, how many, whether it's worn, how it
 * was acquired, and what has been spent. Its stats (damage, armor points, weight,
 * enchantment...) come from the Armory catalog (rules/catalog.ts) by `catalogId`.
 * The document id identifies the entry: read entries back as WithId<InventoryItem>.
 */
export type AcquiredBy = 'bought' | 'added';

export interface InventoryItem {
  /**
   * A catalog id: a weapon, ammunition or shield id from weapons.json / armor.json, an
   * armor piece as "setId:slot", or an items.json id.
   */
  catalogId: string;
  quantity: number;
  equipped: boolean;
  /** Bought in the Armory (gold paid), or added for free (loot or a gift). */
  acquiredBy: AcquiredBy;
  /** Gold paid for the whole stack; null when added. */
  pricePaid: number | null;
  /** Enchantment uses spent (strikes / used); 0 when full. */
  usesSpent: number;
  /** A filled soul gem: the trapped soul's value; null when empty (or not a gem). */
  soul: number | null;
  /** When it was added (server time). */
  addedAt: Date | null;
}

/** What the app sends to create an item: addedAt is the server's time. */
export type NewInventoryItem = Omit<InventoryItem, 'addedAt'>;

/** The fields the player may change on an item they own (firestore.rules). */
export type InventoryItemChange = Partial<
  Pick<InventoryItem, 'equipped' | 'quantity' | 'usesSpent' | 'soul'>
>;
