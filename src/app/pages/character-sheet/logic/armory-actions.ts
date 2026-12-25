/**
 * Buying and adding items, and everything done to inventory items (use, drop, charges,
 * soul gems, scrolls), as pure functions. Each returns the writes to make as one batch
 * (`InventoryCommit`: all of them succeed, or none) with its log line, or a problem.
 * Tested without Angular.
 */
import {
  checkLine,
  InventoryItem,
  InventoryItemChange,
  NewInventoryItem,
  AddedDefense,
  PlayEffect,
  WeaponPoison,
  WithId,
  CurrentResources,
} from '../../../models';
import { OverchargeChoice, overchargeText, usedOf } from '../../../rules/overcharge';
import { LearnedEffects } from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import { discountedPrice, PriceDiscount } from '../../../rules/features';
import { sellTotal } from '../../../rules/selling';
import { isQuestItem } from '../../../rules/custom-items';
import { CHARGE_PER_MAGICKA } from '../../../rules/enchanting';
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
  /** The character's gold after the action (Buy, Sell). */
  gold?: number;
  /** The learned ingredient effects after the action (eating, brewing). */
  learned?: LearnedEffects;
  /** The weapon poisons after the action (coating, a hit, wiping, sheathing). */
  poisons?: Record<string, WeaponPoison>;
  /** The effects list after the action (Feather from a potion, a scroll or an item). */
  effects?: PlayEffect[];
  /** Resistances after a Fiend or Devil item was used (rules/bound.ts). */
  addedDefenses?: AddedDefense[];
  /** Current values after a Constant item changed a maximum (SheetStore adds it). */
  resources?: CurrentResources | null;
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

/** "3× Standard Restore Health", or just the name for one. */
export function countedName(count: number, name: string): string {
  return count > 1 ? `${count}× ${name}` : name;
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
export function buyProblem(
  entry: CatalogEntry,
  quantity: number,
  gold: number,
  discount: PriceDiscount | null = null,
): string | null {
  if (entry.price === null) return 'Not for sale: it has no price';
  const problem = quantityProblem(entry, quantity);
  if (problem) return problem;
  const total = buyTotal(entry, quantity, discount);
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

/**
 * What a new document made from part of `doc` keeps of a custom item: the DM's copy, and where
 * it came from (firestore.rules only accept a custom item from an offer or from such a split).
 */
export function splitOff(doc: WithId<InventoryItem>): Pick<NewInventoryItem, 'custom' | 'from'> {
  return doc.custom ? { custom: doc.custom, from: doc.id } : {};
}

/** Price × quantity, less a discount (Trader's Eye -10%, rounded down). */
export function buyTotal(
  entry: CatalogEntry,
  quantity: number,
  discount: PriceDiscount | null = null,
): number {
  return discountedPrice((entry.price ?? 0) * quantity, discount);
}

/** Buy: price × quantity comes off the gold, in the same batch as the new item. */
export function buy(
  entry: CatalogEntry,
  quantity: number,
  gold: number,
  characterName: string,
  discount: PriceDiscount | null = null,
): InventoryResult {
  const problem = buyProblem(entry, quantity, gold, discount);
  if (problem) return { problem };
  const total = buyTotal(entry, quantity, discount);
  const off = discount ? `, ${discount.label} -${discount.percent}%` : '';
  return {
    commit: {
      create: [newItem(entry, quantity, 'bought', total)],
      gold: gold - total,
      log: itemLine(
        `${characterName} bought ${entry.name}${times(quantity)} (${total} gold${off})`,
      ),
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
    // Arrows still out to be picked up keep their document.
    if (taken === d.quantity && !d.shot) remove.push(d.id);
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
  const problem = countProblem('Drop', docs, count);
  if (problem) return { problem };
  return {
    commit: {
      ...takeFrom(docs, count),
      log: itemLine(`Dropped ${countedName(count, entryName)}`),
    },
  };
}

/** Why this row can't be sold, or null. */
export function sellProblem(
  entry: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
  price: number | null,
): string | null {
  if (docs.some(isQuestItem)) return `${entry.name} is a quest item: it can't be sold`;
  if (docs.some((d) => d.equipped)) return 'Unequip it first';
  if (!price) return `${entry.name} has no price`;
  return null;
}

/** Sell some or all of a row: the items go and the gold comes in, in one batch. */
export function sell(input: {
  entry: CatalogEntry;
  docs: readonly WithId<InventoryItem>[];
  /** The worth of one (rules/selling.ts listPrice). */
  price: number | null;
  count: number;
  gold: number;
  characterName: string;
  bonus: PriceDiscount | null;
}): InventoryResult {
  const { entry, docs, price, count, bonus } = input;
  const problem = sellProblem(entry, docs, price) ?? countProblem('Sell', docs, count);
  if (problem) return { problem };
  const earned = sellTotal(entry, price!, count, bonus);
  if (earned < 1) return { problem: 'Worth less than 1 gold: sell more at once' };
  const extra = bonus ? `, ${bonus.label} +${bonus.percent}%` : '';
  return {
    commit: {
      ...takeFrom(docs, count),
      gold: input.gold + earned,
      log: itemLine(
        `${input.characterName} sold ${countedName(count, entry.name)} (${earned} gold${extra})`,
      ),
    },
  };
}

/** Why this many can't be taken from a row, or null. */
export function countProblem(
  verb: string,
  docs: readonly WithId<InventoryItem>[],
  count: number,
): string | null {
  const owned = total(docs);
  return Number.isInteger(count) && count >= 1 && count <= owned
    ? null
    : `${verb} between 1 and ${owned}`;
}

/** Use a potion, poison or ingredient: `count` go. The player applies the effect. */
export function useItem(
  entry: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
  characterName: string,
  count = 1,
): InventoryResult {
  const verb = useVerb(entry);
  if (!verb) return { problem: `${entry.name} can't be used like that` };
  if (total(docs) < 1) return { problem: `No ${entry.name} left` };
  const problem = countProblem(verb.button, docs, count);
  if (problem) return { problem };
  return {
    commit: {
      ...takeFrom(docs, count),
      log: itemLine(
        `${characterName} ${verb.past} ${countedName(count, entry.name)}`,
        entry.description,
      ),
    },
  };
}

/**
 * Spend one use of an equipped item's Strikes or Used enchantment: its cost per use in
 * charge (refused when the charge is short), or one use of a counted enchantment.
 * Overcharge Item (Enchanter 11) on a Used enchantment spends one extra use, for its dice
 * rolled twice or its DC +2 (`overcharge`); a Strikes one is overcharged on its damage roll.
 */
export function useCharge(
  entry: CatalogEntry,
  item: WithId<InventoryItem>,
  characterName: string,
  overcharge: OverchargeChoice | null = null,
): InventoryResult {
  const uses = itemUses(entry, item);
  if (!uses) return { problem: `${entry.name} has no uses to count` };
  const strikes = entry.enchantment!.kind === 'strikes';
  if (overcharge && strikes)
    return { problem: `Overcharge ${entry.name}'s strike when you roll its damage (Attacks)` };
  const spend = overcharge ? 2 : 1;
  if (uses.left < spend) {
    const short =
      uses.kind === 'charge' ? ` (charge ${uses.charge}, needs ${uses.cost * spend})` : '';
    return {
      problem:
        spend === 2 && uses.left === 1
          ? `Overcharging needs 2 uses; ${entry.name} has 1 left`
          : `${entry.name} has no uses left${short}: recharge it or rest`,
    };
  }
  const change =
    uses.kind === 'charge'
      ? chargeChange(uses.charge - uses.cost * spend, uses.full)
      : { usesSpent: item.usesSpent + spend };
  const left = `${uses.left - spend}/${uses.max} uses left`;
  const dc = usedOf(entry)?.saveDC ?? null;
  const text = overcharge
    ? `${characterName} overcharged ${entry.name}'s enchantment, ${overchargeText(overcharge, dc)} (${left})`
    : `${characterName} ${strikes ? 'struck with' : 'used'} ${entry.name}'s enchantment (${left})`;
  return {
    commit: {
      update: [{ id: item.id, change }],
      log: itemLine(text, entry.enchantment!.text),
    },
  };
}

/** The most magicka worth spending on an item: what fills it (3 charge per point, round up). */
export function magickaToFill(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'charge' | 'usesSpent'>,
): number {
  const uses = itemUses(entry, item);
  if (!uses || uses.kind !== 'charge') return 0;
  return Math.ceil(Math.max(0, uses.full - uses.charge) / CHARGE_PER_MAGICKA);
}

/**
 * Master Enchanter (Bard tale): recharge an enchanted item with your own magicka, 3 charge
 * per point, never above full (only what fills it is spent). The caller puts the magicka in
 * the play state of the same batch (`state`).
 */
export function magickaRecharge(
  entry: CatalogEntry,
  item: WithId<InventoryItem>,
  magicka: number,
  available: number,
  characterName: string,
): { commit: Omit<InventoryCommit, 'state'>; spent: number } | { problem: string } {
  const uses = itemUses(entry, item);
  if (!uses || uses.kind !== 'charge') return { problem: `${entry.name} has no charge to restore` };
  const fill = magickaToFill(entry, item);
  if (fill === 0) return { problem: `${entry.name} is fully charged` };
  if (!Number.isInteger(magicka) || magicka < 1) {
    return { problem: 'Enter the magicka to spend, a whole number above 0' };
  }
  const spent = Math.min(magicka, fill);
  if (spent > available)
    return { problem: `Not enough magicka (needs ${spent}, you have ${available})` };
  const charge = Math.min(uses.full, uses.charge + spent * CHARGE_PER_MAGICKA);
  return {
    spent,
    commit: {
      update: [{ id: item.id, change: chargeChange(charge, uses.full) }],
      log: itemLine(
        `${characterName} recharged ${entry.name} with ${spent} magicka: charge ${uses.charge} → ${charge}`,
        'Master Enchanter: 3 charge per magicka point',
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
  // Scroll Hoard scrolls fade at the long rest (Enchanter 17).
  const fading = items.filter((i) => i.fades);
  if (!update.length && !fading.length) return null;
  const regain = proficientInEnchant ? 2 : 1;
  const lines = [
    ...(update.length
      ? [
          `${update.length} enchanted item${update.length > 1 ? 's' : ''} regained up to ${regain} use${regain > 1 ? 's' : ''}`,
        ]
      : []),
    ...(fading.length
      ? [`${fading.length} Scroll Hoard scroll${fading.length > 1 ? 's' : ''} faded`]
      : []),
  ];
  return {
    commit: {
      ...(update.length ? { update } : {}),
      ...(fading.length ? { remove: fading.map((i) => i.id) } : {}),
      log: itemLine(`Long rest: ${lines.join('; ')}`),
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
    return uses && isSpent(uses)
      ? [{ item, name: item.customName ?? entry?.name ?? item.catalogId }]
      : [];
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
      create: [
        {
          ...newItem(gem, 1, doc.acquiredBy, share),
          catalogId: doc.catalogId,
          ...splitOff(doc),
          soul,
        },
      ],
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
  return { commit: { update, remove: gemChange.remove, log: checkLine(text) } };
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
  // Scroll and Ring (a bonus action) reads without a check.
  const log = bonusAction ? itemLine(text) : checkLine(text);
  return { commit: { ...takeFrom(docs, 1), log } };
}
