/**
 * Trades between two players of a campaign: campaigns/{campaignId}/trades/{uidA_uidB} (the two
 * uids sorted, so a pair has one trade at a time; a closed one is replaced by the next).
 *
 * `from` offers items; `to` accepts them as a gift, or adds items in return, which `from` then
 * confirms. Nothing moves before that last answer: it is one transaction
 * (services/trade-backend.ts) that closes the trade, gives each item to its new owner and
 * replaces the original with a TradedMarker. The rules only allow those writes together.
 */

/** 'offered': `to` answers. 'countered': `to` added items, `from` answers. The rest: closed. */
export type TradeStatus = 'offered' | 'countered' | 'completed' | 'declined' | 'cancelled';

export interface TradeParty {
  uid: string;
  characterId: string;
  /** The character's name; null for `to` until they answer (players can't read each other). */
  name: string | null;
}

export interface TradeItem {
  /** The inventory document in its owner's inventory: always the whole document. */
  itemId: string;
  /**
   * That document as it was offered, without TRADE_OWN_FIELDS. It must still be the same when
   * the trade is completed, so charge, soul, durability and the rest can't change unnoticed.
   */
  item: Record<string, unknown>;
}

export interface Trade {
  /** New for every trade: an answer to an older one (another tab) never counts for this one. */
  key: string;
  /** Both uids, sorted: for the players' own query. */
  players: string[];
  from: TradeParty;
  to: TradeParty;
  gives: TradeItem[];
  /** What `to` adds; [] for a gift. */
  returns: TradeItem[];
  /** The items in words, for both characters' Journals. */
  givesText: string;
  returnsText: string;
  status: TradeStatus;
  closedBy: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** What replaces an inventory document that was traded away. It has no catalogId: not an item. */
export interface TradedMarker {
  /** The document it became in the other inventory. */
  tradedTo: string;
  tradedAt: Date | null;
}

/**
 * Items per side, one inventory document each (a stack is one). Firestore's rules may read 20
 * documents per write: a full trade reads 4 + 2 for each of the 6 items = 16.
 */
export const TRADE_ITEMS_MAX = 3;
/** The longest description of one side's items. */
export const TRADE_TEXT_MAX = 600;
/** The fields that belong to the owner, not to the item: not part of the copy. */
export const TRADE_OWN_FIELDS = ['equipped', 'addedAt', 'acquiredBy', 'pricePaid', 'from'] as const;
