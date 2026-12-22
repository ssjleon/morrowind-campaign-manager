/**
 * Offers of items from the DM (models/offer.model.ts): what is written when one is made,
 * accepted or declined, and the Journal lines. Pure; services/offer-backend.ts sends them.
 */
import {
  CampaignMember,
  CUSTOM_ITEM_ID,
  CustomItem,
  LogLine,
  NewInventoryItem,
  NewOffer,
  Offer,
  OFFER_MESSAGE_MAX,
  OfferedItem,
  OFFERS_AT_ONCE,
  OfferStatus,
} from '../models';
import { CatalogEntry } from '../rules/catalog';

export const OFFER_QUANTITY_MAX = 999;

/** What the DM picked to give: an Armory entry or a custom item (with its entry). */
export interface GiftItem {
  entry: CatalogEntry;
  custom: CustomItem | null;
}

export function offeredItem({ entry, custom }: GiftItem): OfferedItem {
  return custom
    ? { catalogId: CUSTOM_ITEM_ID, name: custom.name, custom }
    : { catalogId: entry.id, name: entry.name, custom: null };
}

/** The most of an item in one go: stacks 999, anything equipped piece by piece 10 offers. */
export function maxGift(entry: Pick<CatalogEntry, 'stackable'>): number {
  return entry.stackable ? OFFER_QUANTITY_MAX : OFFERS_AT_ONCE;
}

export function giftProblem(
  entry: Pick<CatalogEntry, 'stackable'>,
  quantity: number,
  message: string,
): string | null {
  const max = maxGift(entry);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > max)
    return `Enter a quantity from 1 to ${max}`;
  if (message.trim().length > OFFER_MESSAGE_MAX)
    return `Keep the message to ${OFFER_MESSAGE_MAX} characters`;
  return null;
}

/**
 * The offers to write: one with the quantity for things that stack (thrown weapons too); one
 * per piece for the rest, because each is equipped, damaged and enchanted on its own.
 */
export function newOffers(input: {
  gift: GiftItem;
  quantity: number;
  message: string;
  playerId: string;
  member: Pick<CampaignMember, 'characterId'>;
  characterName: string;
  /** "Don't announce this in the party Journal". */
  quiet?: boolean;
}): NewOffer[] {
  const { gift, quantity } = input;
  const offer: NewOffer = {
    characterId: input.member.characterId,
    ownerId: input.playerId,
    characterName: input.characterName,
    item: offeredItem(gift),
    quantity: gift.entry.stackable ? quantity : 1,
    message: input.message.trim(),
    quiet: input.quiet ?? false,
  };
  return gift.entry.stackable ? [offer] : Array.from({ length: quantity }, () => offer);
}

/** The inventory document an accepted offer becomes (its id is the offer's id). */
export function acceptedItem(offer: Pick<Offer, 'item' | 'quantity'>): NewInventoryItem {
  return {
    catalogId: offer.item.catalogId,
    quantity: offer.quantity,
    equipped: false,
    acquiredBy: 'added',
    pricePaid: null,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: null,
    customEnchantment: null,
    brew: null,
    ...(offer.item.custom ? { custom: offer.item.custom } : {}),
  };
}

export function offerName(offer: Pick<Offer, 'item' | 'quantity'>): string {
  return offer.quantity > 1 ? `${offer.quantity}× ${offer.item.name}` : offer.item.name;
}

/** The Journal line for a status, or null when there is nothing to tell. */
export function offerLine(offer: Offer, status: OfferStatus): LogLine | null {
  const what = offerName(offer);
  const who = offer.characterName;
  const text: Partial<Record<OfferStatus, string>> = {
    pending: `The DM offered ${who} ${what}`,
    accepted: `${who} accepted ${what} from the DM`,
    declined: `${who} declined ${what} from the DM`,
    withdrawn: `The DM took back the offer of ${what}`,
  };
  const line = text[status];
  if (!line) return null;
  const detail = status === 'pending' && offer.message ? `“${offer.message}”` : null;
  return { kind: 'item', text: line, detail, flag: null };
}

/**
 * Whether the player's app still has to write this offer to the Journal: a new one, or one
 * withdrawn after the player had seen it. (Accepting and declining log themselves.)
 */
export function needsNote(offer: Pick<Offer, 'status' | 'noted'>): boolean {
  if (offer.status === 'pending') return offer.noted === null;
  return offer.status === 'withdrawn' && offer.noted === 'pending';
}

export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = {
  pending: 'Waiting for an answer',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  cancelled: 'Cancelled: they left the campaign',
};

/** Answered and nothing left to tell the player: the DM may clear it from the list. */
export function canClear(offer: Pick<Offer, 'status' | 'noted'>): boolean {
  return offer.status !== 'pending' && !needsNote(offer);
}

/** Pending first, then the newest. */
export function sortOffers<T extends Pick<Offer, 'status' | 'createdAt'>>(offers: readonly T[]) {
  const time = (o: T) => o.createdAt?.getTime() ?? Infinity;
  return [...offers].sort(
    (a, b) =>
      Number(b.status === 'pending') - Number(a.status === 'pending') || time(b) - time(a) || 0,
  );
}
