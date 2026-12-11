/**
 * Buying and adding items, and everything done to inventory items (use, drop, charges,
 * soul gems, scrolls), as pure functions. Each returns the writes to make as one batch
 * (`InventoryCommit`: all of them succeed, or none) with its log line, or a problem.
 * Tested without Angular.
 */
import {
  InventoryItem,
  InventoryItemChange,
  NewInventoryItem,
  WeaponPoison,
  WithId,
} from '../../../models';
import { LearnedEffects } from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import {
  chargeAfterLongRest,
  chargeAfterRecharge,
  chargeChange,
  isSpent,
  itemUses,
  soulProblem,
  usesSpentAfterLongRest,
} from '../../../rules/enchantment';
import { LogLine } from './actions';
import type { SheetState } from './derive';
import { useVerb } from './items';

/** Firestore rules cap a stack at 999. */
export const MAX_QUANTITY = 999;

/** The writes of one inventory action, sent as one batch with its log line. */
export interface InventoryCommit {
  create?: NewInventoryItem[];
  update?: { id: string; change: InventoryItemChange }[];
  remove?: string[];
  /** The character's gold after the action (Buy). */
  gold?: number;
  /** The learned ingredient effects after the action (eating, brewing). */
  learned?: LearnedEffects;
  /** The weapon poisons after the action (coating, a hit, wiping, sheathing). */
  poisons?: Record<string, WeaponPoison>;
  /**
   * The whole play state after the action, when it changes more than the fields above
   * (Meditation: the short rest and the item's use go out in one batch).
   */
  state?: SheetState;
  log: LogLine;
}

export type InventoryResult = { commit: InventoryCommit } | { problem: string };

function itemLine(text: string, detail: string | null = null): LogLine {
  return { kind: 'item', text, detail, flag: null };
}

function times(quantity: number): string {
  return quantity > 1 ? ` x${quantity}` : '';
}

/** A whole number from 1 to 999, and 1 for items that don't stack. */
export function quantityProblem(entry: CatalogEntry, quantity: number): string | null {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return `Enter a quantity from 1 to ${MAX_QUANTITY}`;
  }
  if (!entry.stackable && quantity !== 1) return `${entry.name} is bought one at a time`;
  return null;
}

/** Why Buy is disabled, or null. */
export function buyProblem(entry: CatalogEntry, quantity: number, gold: number): string | null {
  if (entry.price === null) return 'Not for sale: it has no price';
  const problem = quantityProblem(entry, quantity);
  if (problem) return problem;
  const total = entry.price * quantity;
  if (total > gold) return `Not enough gold: costs ${total}, you have ${gold}`;
  return null;
}

function newItem(
  entry: CatalogEntry,
  quantity: number,
  acquiredBy: NewInventoryItem['acquiredBy'],
  pricePaid: number | null,
): NewInventoryItem {
  return {
    catalogId: entry.id,
    quantity,
    equipped: false,
    acquiredBy,
    pricePaid,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: null,
    customEnchantment: null,
    brew: null,
  };
}

/** Buy: price × quantity comes off the gold, in the same batch as the new item. */
export function buy(
  entry: CatalogEntry,
  quantity: number,
  gold: number,
  characterName: string,
): InventoryResult {
  const problem = buyProblem(entry, quantity, gold);
  if (problem) return { problem };
  const total = entry.price! * quantity;
  return {
    commit: {
      create: [newItem(entry, quantity, 'bought', total)],
      gold: gold - total,
      log: itemLine(`${characterName} bought ${entry.name}${times(quantity)} (${total} gold)`),
    },
  };
}

/** Add (loot or a gift): free. */
export function add(entry: CatalogEntry, quantity: number, characterName: string): InventoryResult {
  const problem = quantityProblem(entry, quantity);
  if (problem) return { problem };
  return {
    commit: {
      create: [newItem(entry, quantity, 'added', null)],
      log: itemLine(`${characterName} added ${entry.name}${times(quantity)} (free)`),
    },
  };
}

/**
 * Takes `count` out of a row's documents, largest first: lowers quantities and deletes
 * the documents that run out.
 */
export function takeFrom(
  docs: readonly WithId<InventoryItem>[],
  count: number,
): Pick<InventoryCommit, 'update' | 'remove'> {
  const update: InventoryCommit['update'] = [];
  const remove: string[] = [];
  let left = count;
  for (const d of [...docs].sort((a, b) => b.quantity - a.quantity)) {
    if (left <= 0) break;
    const taken = Math.min(left, d.quantity);
    left -= taken;
    if (taken === d.quantity) remove.push(d.id);
    else update.push({ id: d.id, change: { quantity: d.quantity - taken } });
  }
  return { update, remove };
}

function total(docs: readonly WithId<InventoryItem>[]): number {
  return docs.reduce((sum, d) => sum + d.quantity, 0);
}

/** Drop some or all of a row. */
export function drop(
  entryName: string,
  docs: readonly WithId<InventoryItem>[],
  count: number,
): InventoryResult {
  const quantity = total(docs);
  if (!Number.isInteger(count) || count < 1 || count > quantity) {
    return { problem: `Drop between 1 and ${quantity}` };
  }
  return {
    commit: {
      ...takeFrom(docs, count),
      log: itemLine(count > 1 ? `Dropped ${count} × ${entryName}` : `Dropped ${entryName}`),
    },
  };
}

/** Use a potion, poison or ingredient: one goes. The player applies the effect. */
export function useItem(
  entry: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
  characterName: string,
): InventoryResult {
  const verb = useVerb(entry);
  if (!verb) return { problem: `${entry.name} can't be used like that` };
  if (total(docs) < 1) return { problem: `No ${entry.name} left` };
  return {
    commit: {
      ...takeFrom(docs, 1),
      log: itemLine(`${characterName} ${verb.past} ${entry.name}`, entry.description),
    },
  };
}

/**
 * Spend one use of an equipped item's Strikes or Used enchantment: its cost per use in
 * charge (refused when the charge is short), or one use of a counted enchantment.
 */
export function useCharge(
  entry: CatalogEntry,
  item: WithId<InventoryItem>,
  characterName: string,
): InventoryResult {
  const uses = itemUses(entry, item);
  if (!uses) return { problem: `${entry.name} has no uses to count` };
  if (uses.left < 1) {
    const short = uses.kind === 'charge' ? ` (charge ${uses.charge}, needs ${uses.cost})` : '';
    return { problem: `${entry.name} has no uses left${short}: recharge it or rest` };
  }
  const change =
    uses.kind === 'charge'
      ? chargeChange(uses.charge - uses.cost, uses.full)
      : { usesSpent: item.usesSpent + 1 };
  const kind = entry.enchantment!.kind === 'strikes' ? 'struck with' : 'used';
  return {
    commit: {
      update: [{ id: item.id, change }],
      log: itemLine(
        `${characterName} ${kind} ${entry.name}'s enchantment (${uses.left - 1}/${uses.max} uses left)`,
        entry.enchantment!.text,
      ),
    },
  };
}

/**
 * Long rest: every enchanted item with uses spent gets 1 back, or 2 when proficient in
 * Enchant. Null when nothing changes.
 */
export function longRestCharges(
  items: readonly WithId<InventoryItem>[],
  entryOf: (item: InventoryItem) => CatalogEntry | undefined,
  proficientInEnchant: boolean,
): InventoryResult | null {
  const update = items.flatMap((item) => {
    const uses = itemUses(entryOf(item), item);
    if (!uses || !isSpent(uses)) return [];
    const change =
      uses.kind === 'charge'
        ? chargeChange(
            chargeAfterLongRest(uses.charge, uses.full, uses.cost, proficientInEnchant),
            uses.full,
          )
        : { usesSpent: usesSpentAfterLongRest(item.usesSpent, proficientInEnchant) };
    return [{ id: item.id, change }];
  });
  if (!update.length) return null;
  const regain = proficientInEnchant ? 2 : 1;
  return {
    commit: {
      update,
      log: itemLine(
        `Long rest: ${update.length} enchanted item${update.length > 1 ? 's' : ''} regained up to ${regain} use${regain > 1 ? 's' : ''}`,
      ),
    },
  };
}

/**
 * Meditation's item: one use back on a carried enchanted item that has spent some (charge
 * items: + the cost per use, never above full; counted items: one use fewer spent).
 */
export function meditationItemChange(
  item: WithId<InventoryItem>,
  entry: CatalogEntry | undefined,
): { id: string; change: InventoryItemChange } | { problem: string } {
  const uses = itemUses(entry, item);
  if (!uses) return { problem: 'That item has no uses' };
  if (!isSpent(uses)) return { problem: `${entry?.name ?? 'That item'} is already full` };
  const change =
    uses.kind === 'charge'
      ? chargeChange(Math.min(uses.full, uses.charge + uses.cost), uses.full)
      : { usesSpent: Math.max(0, item.usesSpent - 1) };
  return { id: item.id, change };
}

/** The carried enchanted items Meditation can give a use back to. */
export function meditationItems(
  items: readonly WithId<InventoryItem>[],
  entryOf: (item: InventoryItem) => CatalogEntry | undefined,
): { item: WithId<InventoryItem>; name: string }[] {
  return items.flatMap((item) => {
    const entry = entryOf(item);
    const uses = itemUses(entry, item);
    return uses && isSpent(uses) ? [{ item, name: item.customName ?? entry?.name ?? item.catalogId }] : [];
  });
}

/**
 * Puts a soul into one gem of a stack. The filled gem becomes its own document: one gem
 * of a stack of several is split off (created with its soul).
 */
export function fillGem(
  gem: CatalogEntry,
  doc: WithId<InventoryItem>,
  soul: number,
  characterName: string,
): InventoryResult {
  const problem = soulProblem(gem, soul);
  if (problem) return { problem };
  if (doc.soul !== null) return { problem: `This ${gem.name} already holds a soul` };
  const log = itemLine(`${characterName} trapped a soul of ${soul} in ${gem.name}`);
  if (doc.quantity === 1) return { commit: { update: [{ id: doc.id, change: { soul } }], log } };
  const share = doc.pricePaid === null ? null : Math.round(doc.pricePaid / doc.quantity);
  return {
    commit: {
      update: [{ id: doc.id, change: { quantity: doc.quantity - 1 } }],
      create: [{ ...newItem(gem, 1, doc.acquiredBy, share), soul }],
      log,
    },
  };
}

/**
 * What happens to a soul gem whose soul was used (or lost): used up, except Azura's Star,
 * which is emptied. With `kept` (Soul Saver after a failure) nothing happens to it.
 */
export function gemSpent(
  gem: CatalogEntry,
  gemDoc: WithId<InventoryItem>,
  kept = false,
): Pick<InventoryCommit, 'update' | 'remove'> {
  if (kept) return { update: [], remove: [] };
  return gem.reusableGem
    ? { update: [{ id: gemDoc.id, change: { soul: null } }], remove: [] }
    : takeFrom([gemDoc], 1);
}

/**
 * Recharging with a soul gem (an action and a DC 10 Enchant check, rolled by the caller).
 * Success: the item regains charge equal to the soul's value, never above full. Either
 * way the gem is used up, except Azura's Star, which is emptied; after a failure Soul
 * Saver (`soulSaved`) keeps the soul in the gem.
 */
export function recharge(
  gem: CatalogEntry,
  gemDoc: WithId<InventoryItem>,
  target: CatalogEntry,
  targetDoc: WithId<InventoryItem>,
  success: boolean,
  characterName: string,
  soulSaved = false,
): InventoryResult {
  if (gemDoc.soul === null) return { problem: `This ${gem.name} is empty` };
  const uses = itemUses(target, targetDoc);
  if (!uses || uses.kind !== 'charge') return { problem: `${target.name} can't be recharged` };
  if (uses.charge >= uses.full) return { problem: `${target.name} is fully charged` };

  const gemChange = gemSpent(gem, gemDoc, !success && soulSaved);
  const update = [...(gemChange.update ?? [])];
  let text: string;
  if (success) {
    const charge = chargeAfterRecharge(uses.charge, uses.full, gemDoc.soul);
    update.push({ id: targetDoc.id, change: chargeChange(charge, uses.full) });
    const left = Math.floor(charge / uses.cost);
    text = `${characterName} recharged ${target.name} with a soul of ${gemDoc.soul}: charge ${charge}/${uses.full}, ${left} of ${uses.max} uses`;
  } else if (soulSaved) {
    text = `${characterName} failed to recharge ${target.name}: Soul Saver keeps the soul of ${gemDoc.soul} in the gem`;
  } else {
    text = `${characterName} failed to recharge ${target.name}: the soul of ${gemDoc.soul} is lost`;
  }
  return { commit: { update, remove: gemChange.remove, log: itemLine(text) } };
}

/** Reading a scroll uses it up, whether the spell was cast or the scroll crumbled. */
export function readScroll(
  scroll: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
  cast: boolean,
  spellName: string,
  characterName: string,
  bonusAction: boolean,
): InventoryResult {
  if (!scroll.scroll) return { problem: `${scroll.name} isn't a scroll` };
  if (total(docs) < 1) return { problem: `No ${scroll.name} left` };
  const how = bonusAction ? ' (bonus action)' : '';
  const text = cast
    ? `${characterName} read ${scroll.name}${how}: ${spellName} is cast (DC ${scroll.scroll.saveDC} / +${scroll.scroll.spellAttack})`
    : `${characterName} read ${scroll.name}${how}: the scroll crumbles`;
  return { commit: { ...takeFrom(docs, 1), log: itemLine(text) } };
}
