/**
 * A character's inventory, stored in the Firestore subcollection
 * characters/{characterId}/inventory, one document per entry.
 *
 * It is kept out of the character document so the campaign's DM can add or remove
 * items without having write access to the player's choices.
 * The document id identifies the entry: read entries back as WithId<InventoryItem>.
 */
import { ArmorSlot } from './armor.model';

export type InventoryItem =
  | { kind: 'weapon'; weaponId: string; quantity: number; equipped: boolean }
  /** Armor pieces have no id of their own: a piece is its set plus its slot. */
  | { kind: 'armor'; armorSetId: string; slot: ArmorSlot; equipped: boolean }
  | { kind: 'shield'; shieldId: string; equipped: boolean }
  | { kind: 'ammunition'; ammunitionId: string; quantity: number }
  /** Anything not in the Armory data: potions, keys, quest items... */
  | { kind: 'misc'; name: string; weight: number; quantity: number; notes?: string };

export type InventoryItemKind = InventoryItem['kind'];
