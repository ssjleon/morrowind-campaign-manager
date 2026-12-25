import type { CustomItem } from './custom-item.model';
import { BrewedPotion } from './potion.model';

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
/** The catalogId of every brewed potion; its entry comes from `brew` (custom:<docId>). */
export const BREWED_POTION_ID = 'brewed-potion';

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
  /**
   * Uses spent, only for enchantments counted in uses ("3 per day", artifacts without a
   * charge); 0 when full. Older documents used it for charged items too: rules/enchantment.ts
   * turns that into charge (currentCharge), and the next write sets `charge` and 0 here.
   * A repair tool counts its uses here too (on a stack: those of the tool in use).
   */
  usesSpent: number;
  /**
   * Current charge of an enchantment measured in charge (a charge and a cost per use);
   * null when full (or not charged). Uses left = floor(charge ÷ cost per use).
   */
  charge: number | null;
  /** A filled soul gem: the trapped soul's value; null when empty (or not a gem). */
  soul: number | null;
  /**
   * A player-made enchanted item, scroll or brewed potion: its name (1-40 characters);
   * null otherwise.
   */
  customName: string | null;
  /** The enchantment the player made (rules/enchanting.ts); never changes once made. */
  customEnchantment: CustomEnchantment | null;
  /** A brewed potion (catalogId BREWED_POTION_ID): its effects; null otherwise. */
  brew: BrewedPotion | null;
  /** When it was added (server time). */
  addedAt: Date | null;
  /**
   * A Scroll Hoard scroll (Enchanter 17): written free, it fades (is removed) at the next long
   * rest if unused. Absent on every other item.
   */
  fades?: true;
  /**
   * Current durability of a weapon, armor piece or shield, stored only below full (absent =
   * full, so older items need nothing). 0 = broken: never equipped (rules/durability.ts).
   */
  durability?: number;
  /**
   * Arrows, bolts and thrown weapons: pieces used since the last pickup (absent = none). They
   * aren't part of `quantity`, which may be 0 only while some are out (rules/ammunition.ts).
   */
  shot?: number;
  /**
   * An item the DM made (catalogId CUSTOM_ITEM_ID): the full copy from the accepted offer,
   * never changed. Absent on every other item. When the player enchants it, `customName` and
   * `customEnchantment` come on top.
   */
  custom?: CustomItem;
  /**
   * Only on a custom item split off or enchanted from another document of the player's: that
   * document's id. The rules check the item really came from there.
   */
  from?: string;
}

export type CustomEnchantmentKind = 'strikes' | 'used' | 'constant' | 'scroll';

/** A spell bound into an item, at the strength and duration the maker chose. */
export interface EnchantedSpell {
  spellId: string;
  /**
   * The chosen strength: dice text ("2d6", "1d4") for a spell rolled in dice, a number for a
   * fixed amount (Feather 20 points), null when the spell has no strength to scale.
   */
  magnitude: string | number | null;
  /** The chosen duration: rounds, dice text for a rolled duration, null for none/Constant. */
  duration: string | number | null;
}

/** An enchantment made by the player (Armory, "Making an enchanted item"). */
export interface CustomEnchantment {
  kind: CustomEnchantmentKind;
  /** One or two spells; both go off together. */
  spells: EnchantedSpell[];
  /** Charge when full: the soul's value (+ cost per use with Master Enchanter). */
  fullCharge: number;
  costPerUse: number;
  /** The maker's save DC and spell attack, fixed when it was made. */
  saveDC: number;
  spellAttack: number;
}

/** What the app sends to create an item: addedAt is the server's time. */
export type NewInventoryItem = Omit<InventoryItem, 'addedAt'>;

/**
 * The fields the player may change on an item they own (firestore.rules); customName only
 * on a brewed potion (Rename).
 */
export type InventoryItemChange = Partial<
  Pick<InventoryItem, 'equipped' | 'quantity' | 'usesSpent' | 'charge' | 'soul' | 'customName'>
> & {
  /** null = full again: the field is removed. */
  durability?: number | null;
  /** null = nothing left to pick up: the field is removed. */
  shot?: number | null;
};
