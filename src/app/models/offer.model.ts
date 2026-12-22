/**
 * Items the DM offers to a player: campaigns/{campaignId}/offers/{offerId}. The DM creates
 * and withdraws them; the player accepts or declines. Nothing reaches an inventory before the
 * player accepts: then the player's own app writes inventory/{offerId} (the offer's id, so
 * the same offer can never be added twice) in the same transaction that closes the offer.
 */
import { CustomItem } from './custom-item.model';

/** 'cancelled': the player left or was removed while it was pending. */
export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'cancelled';

export interface OfferedItem {
  /** An Armory id, or CUSTOM_ITEM_ID with the full copy in `custom`. */
  catalogId: string;
  /** For lists, without loading the Armory. */
  name: string;
  custom: CustomItem | null;
}

export interface Offer {
  characterId: string;
  /** The player, who is the only one besides the DM to read it. */
  ownerId: string;
  characterName: string;
  item: OfferedItem;
  quantity: number;
  /** The DM's message, or ''. At most 500 characters. */
  message: string;
  /** Accepting posts nothing in the party Journal. Missing on older offers: announced. */
  quiet?: boolean;
  status: OfferStatus;
  /**
   * The last status the player's app wrote to the character's Journal (only the player may
   * write there), set together with that line, so each one is logged once.
   */
  noted: OfferStatus | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export type NewOffer = Omit<Offer, 'status' | 'noted' | 'createdAt' | 'updatedAt'>;

export const OFFER_MESSAGE_MAX = 500;
/** Offers written at once: items that don't stack are offered one by one. */
export const OFFERS_AT_ONCE = 10;
