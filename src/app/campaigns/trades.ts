/**
 * Trades between players (models/trade.model.ts): what may be offered, how a stack is split,
 * what the last step writes, and the wording. Pure; services/trade-backend.ts sends it, and
 * firestore.rules checks the same texts and ids.
 */
import {
  InventoryItem,
  LogLine,
  NewJournalEvent,
  Trade,
  TRADE_ITEMS_MAX,
  TRADE_OWN_FIELDS,
  TRADE_TEXT_MAX,
  TradeItem,
  TradeParty,
  TradeStatus,
  WithId,
} from '../models';
import type { CatalogEntry } from '../rules/catalog';
import { durabilityOf, toolUses } from '../rules/durability';
import { isSpent, itemUses } from '../rules/enchantment';

/** The one trade document of two players. */
export const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export const isOpen = (t: Pick<Trade, 'status'>) =>
  t.status === 'offered' || t.status === 'countered';

export type TradeSide = 'from' | 'to';

export function sideOf(t: Pick<Trade, 'from' | 'to'>, uid: string): TradeSide | null {
  return t.from.uid === uid ? 'from' : t.to.uid === uid ? 'to' : null;
}

/** Whose answer an open trade waits for. */
export function turnOf(t: Pick<Trade, 'status'>): TradeSide | null {
  return t.status === 'offered' ? 'to' : t.status === 'countered' ? 'from' : null;
}

export const needsAnswerFrom = (t: Pick<Trade, 'status' | 'from' | 'to'>, uid: string) =>
  isOpen(t) && turnOf(t) === sideOf(t, uid);

export const otherParty = (t: Pick<Trade, 'from' | 'to'>, uid: string): TradeParty =>
  t.from.uid === uid ? t.to : t.from;

/** Ids of what the last step writes: the same for a retry, so nothing is written twice. */
export const tradeId = (pair: string, key: string) => `trade~${pair}~${key}`;
export const receivedId = (pair: string, key: string, side: TradeSide, slot: number) =>
  `${tradeId(pair, key)}~${side === 'from' ? 'a' : 'b'}~${slot}`;

// ---------------------------------------------------------------- what may be offered

/** Why this inventory document can't be offered, or null. */
export function tradeProblem(
  item: WithId<InventoryItem>,
  context: {
    /** Real gear a bound spell set aside: id -> the bound item. */
    setAside?: Readonly<Record<string, string>>;
    poisons?: Readonly<Record<string, unknown>>;
    /** Documents in the player's other open trades -> who they were offered to. */
    offered?: ReadonlyMap<string, string>;
  } = {},
): string | null {
  const bound = context.setAside?.[item.id];
  if (bound) return `Set aside by ${bound}: end the spell and unequip it first`;
  if (context.poisons?.[item.id]) return 'Coated with poison: wipe it off first';
  if (item.equipped) return 'Equipped: unequip it first';
  if (item.shot) return 'Pick up the ones you used first';
  if (item.fades) return 'A Scroll Hoard scroll fades at your next long rest';
  const other = context.offered?.get(item.id);
  return other ? `Already offered to ${other}` : null;
}

/** Whether part of a stack can be offered: its charge or spent uses belong to all of it. */
export function canSplit(
  item: Pick<InventoryItem, 'quantity' | 'usesSpent' | 'charge' | 'customEnchantment'> & {
    durability?: number;
  },
): boolean {
  return (
    item.quantity > 1 &&
    !item.usesSpent &&
    (item.charge ?? null) === null &&
    !item.customEnchantment &&
    item.durability === undefined
  );
}

export interface TradePick {
  itemId: string;
  quantity: number;
}

/** Takes `quantity` from a row's documents, the largest first (as few as possible). */
export function picksFrom(docs: readonly WithId<InventoryItem>[], quantity: number): TradePick[] {
  const picks: TradePick[] = [];
  let left = quantity;
  for (const d of [...docs].sort((a, b) => b.quantity - a.quantity)) {
    if (left <= 0) break;
    const taken = Math.min(left, d.quantity);
    picks.push({ itemId: d.id, quantity: taken });
    left -= taken;
  }
  return picks;
}

export function picksProblem(picks: readonly TradePick[]): string | null {
  if (!picks.length) return 'Pick at least one item';
  if (picks.length > TRADE_ITEMS_MAX)
    return `At most ${TRADE_ITEMS_MAX} items per side: a stack counts as one, but each pile that was added separately counts on its own`;
  return null;
}

/** The part of an inventory document that goes into the trade. */
export function tradeCopy(data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([k]) => !(TRADE_OWN_FIELDS as readonly string[]).includes(k)),
  );
}

/** The stack as two new documents (without addedAt): what is offered, and what stays. */
export function splitDocs(
  data: Readonly<Record<string, unknown>>,
  sourceId: string,
  quantity: number,
): [offered: Record<string, unknown>, rest: Record<string, unknown>] {
  const total = data['quantity'] as number;
  const paid = typeof data['pricePaid'] === 'number' ? data['pricePaid'] : null;
  const share = paid === null ? null : Math.round((paid * quantity) / total);
  const part = (count: number, pricePaid: number | null) => ({
    ...tradeCopy(data),
    quantity: count,
    equipped: false,
    acquiredBy: data['acquiredBy'],
    pricePaid,
    // Only custom items say where they came from; the rules check both halves add up.
    ...(data['custom'] ? { from: sourceId } : {}),
  });
  return [
    part(quantity, share),
    part(total - quantity, paid === null || share === null ? null : paid - share),
  ];
}

/** The inventory document an item becomes for its new owner (without addedAt). */
export function receivedDoc(item: TradeItem): Record<string, unknown> {
  return { ...item.item, equipped: false, acquiredBy: 'added', pricePaid: null };
}

/** The same content; Firestore returns map keys in its own order. */
export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return (
    keys.length === Object.keys(y).length && keys.every((k) => k in y && sameContent(x[k], y[k]))
  );
}

/** Whether an offered document is still what was offered, and free to go. */
export function stillOffered(
  offered: TradeItem,
  data: Readonly<Record<string, unknown>> | null | undefined,
): boolean {
  return !!data && data['equipped'] === false && sameContent(tradeCopy(data), offered.item);
}

// ---------------------------------------------------------------- the wording

/** "3× Iron Arrow", "Ember Ring (Expensive Ring, charge 280/400)". */
export function tradeItemText(entry: CatalogEntry | undefined, item: InventoryItem): string {
  const name = entry?.name ?? item.customName ?? item.custom?.name ?? item.catalogId;
  const uses = itemUses(entry, item);
  const durability = durabilityOf(entry, item);
  const tool = toolUses(entry, item);
  const facts = [
    ...(item.customEnchantment && entry?.baseName ? [entry.baseName] : []),
    ...(uses && isSpent(uses)
      ? [
          uses.kind === 'charge'
            ? `charge ${uses.charge}/${uses.full}`
            : `${uses.left} of ${uses.max} uses`,
        ]
      : []),
    ...(tool && tool.left < tool.max ? [`${tool.left} of ${tool.max} uses`] : []),
    ...(durability && durability.current < durability.full
      ? [`durability ${durability.current}/${durability.full}`]
      : []),
    ...(item.soul ? [`soul ${item.soul}`] : []),
  ];
  const count = item.quantity > 1 ? `${item.quantity}× ` : '';
  return `${count}${name}${facts.length ? ` (${facts.join(', ')})` : ''}`;
}

/** `returnsText` until something is given in return. */
export const NOTHING = 'nothing';

/** One side's items in words, within what the rules accept. */
export function itemsText(texts: readonly string[]): string {
  const all = texts.join('; ');
  return all.length <= TRADE_TEXT_MAX ? all : `${all.slice(0, TRADE_TEXT_MAX - 1)}…`;
}

/** A completed trade in one character's Journal. firestore.rules builds the same text. */
export function completedLine(t: Trade, side: TradeSide): LogLine {
  const me = side === 'from' ? t.from : t.to;
  const other = side === 'from' ? t.to : t.from;
  const [gave, got] = side === 'from' ? [t.givesText, t.returnsText] : [t.returnsText, t.givesText];
  return {
    kind: 'item',
    text: `${me.name} completed a trade with ${other.name}`,
    detail: `Gave: ${gave}. Received: ${got}.`,
    flag: null,
  };
}

/** The party Journal's event: who, never what. */
export function tradeEvent(t: Trade): NewJournalEvent {
  return {
    event: 'trade',
    characterId: t.from.characterId,
    characterName: t.from.name,
    data: { withId: t.to.characterId, withName: t.to.name ?? '' },
  };
}

/** What the acting player's own Journal says about a step before the last one. */
export function stepLine(
  step: 'offered' | 'countered' | 'declined' | 'cancelled',
  me: string,
  other: string,
  detail: string | null = null,
): LogLine {
  const text = {
    offered: `${me} offered ${other} a trade`,
    countered: `${me} added items to the trade with ${other}`,
    declined: `${me} declined the trade with ${other}`,
    cancelled: `${me} cancelled the trade with ${other}`,
  }[step];
  return { kind: 'item', text, detail, flag: null };
}

export const TRADE_STATUS_TEXT: Record<TradeStatus, string> = {
  offered: 'Waiting for an answer',
  countered: 'Items added in return',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

/** Open trades first, then the newest. */
export function sortTrades<T extends Pick<Trade, 'status' | 'updatedAt'>>(trades: readonly T[]) {
  const time = (t: T) => t.updatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return [...trades].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || time(b) - time(a));
}
