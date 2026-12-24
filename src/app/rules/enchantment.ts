/**
 * Enchantment charge, uses and recharging (Armory, "Charge and uses" and "Recharging"). Pure.
 *
 * - An enchantment with a charge and a cost per use is measured in charge: each use spends
 *   the cost, uses left = floor(charge ÷ cost), full uses = floor(full charge ÷ cost). The
 *   current charge is stored on the item (`charge`, null = full).
 * - Enchantments with directly given uses (artifacts, "3 per day", no charge) keep a simple
 *   counter (`usesSpent`).
 * - Constant enchantments never run out; enchanted ammunition has no charges (it goes off
 *   once, on a hit, and the shot is spent).
 * - A long rest gives each enchanted item 1 use back (= its cost per use in charge), or 2 if
 *   the one carrying it is proficient in Enchant, never above full. A short rest nothing.
 * - A filled soul gem restores charge equal to the soul's value on a DC 10 Enchant check
 *   (never above full charge). Either way the gem is used up, except Azura's Star.
 */
import { InventoryItem, InventoryItemChange } from '../models';
import { CatalogEntry } from './catalog';

/** The Enchant check to recharge an item with a soul gem. */
export const RECHARGE_DC = 10;

/** Where an item's save DC comes from, for its explanation on the sheet. */
export const ITEM_DC_TEXT = 'Set by the item, not by your own numbers.';
export const MAKER_DC_TEXT =
  "The maker's DC when it was enchanted: 8 + proficiency bonus (if proficient in Enchant) + Intelligence mod, plus Master Artificer.";

/** Full charge and cost per use of an enchantment measured in charge; null otherwise. */
export function chargeOf(entry: CatalogEntry | undefined): { full: number; cost: number } | null {
  const e = entry?.enchantment;
  if (!entry || !e || entry.category === 'ammunition') return null;
  if (e.kind !== 'strikes' && e.kind !== 'used') return null;
  if (!e.charge || !e.costPerUse || e.charge < 1 || e.costPerUse < 1) return null;
  return { full: e.charge, cost: e.costPerUse };
}

/** The item's full uses; null when they aren't counted (constant, ammunition, plain). */
export function maxUses(entry: CatalogEntry | undefined): number | null {
  const charged = chargeOf(entry);
  if (charged) return Math.floor(charged.full / charged.cost);
  const e = entry?.enchantment;
  if (!entry || !e || entry.category === 'ammunition') return null;
  if (e.kind !== 'strikes' && e.kind !== 'used') return null;
  return e.uses && e.uses > 0 ? e.uses : null;
}

/** Uses left from the uses spent, for counted enchantments (never below 0). */
export function usesLeft(max: number, usesSpent: number): number {
  return Math.max(0, max - usesSpent);
}

/** Uses that a charge gives: floor(charge ÷ cost per use). */
export function usesFromCharge(charge: number, cost: number): number {
  return Math.floor(charge / cost);
}

/**
 * The current charge. Null means full, unless an older document still counts uses spent:
 * then each spent use took one cost per use (never below 0).
 */
export function currentCharge(
  item: Pick<InventoryItem, 'charge' | 'usesSpent'>,
  full: number,
  cost: number,
): number {
  if (item.charge !== null) return Math.min(Math.max(0, item.charge), full);
  return Math.max(0, full - item.usesSpent * cost);
}

/** The change that stores a charge: null when full; it also clears an old uses count. */
export function chargeChange(charge: number, full: number): InventoryItemChange {
  return { charge: charge >= full ? null : charge, usesSpent: 0 };
}

/** What the inventory shows: "Charge 280/400 · 7 of 10 uses", or a plain uses counter. */
export type ItemUses =
  | { kind: 'charge'; charge: number; full: number; cost: number; left: number; max: number }
  | { kind: 'counter'; left: number; max: number };

export function itemUses(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'charge' | 'usesSpent'>,
): ItemUses | null {
  const charged = chargeOf(entry);
  if (charged) {
    const charge = currentCharge(item, charged.full, charged.cost);
    return {
      kind: 'charge',
      charge,
      full: charged.full,
      cost: charged.cost,
      left: usesFromCharge(charge, charged.cost),
      max: usesFromCharge(charged.full, charged.cost),
    };
  }
  const max = maxUses(entry);
  return max === null ? null : { kind: 'counter', left: usesLeft(max, item.usesSpent), max };
}

/** Whether the item is not at full uses (charge below full, or uses spent). */
export function isSpent(uses: ItemUses | null): boolean {
  if (!uses) return false;
  return uses.kind === 'charge' ? uses.charge < uses.full : uses.left < uses.max;
}

/** Uses regained after a long rest: 1, or 2 when proficient in Enchant. */
export function longRestRegain(proficientInEnchant: boolean): number {
  return proficientInEnchant ? 2 : 1;
}

/** usesSpent after a long rest (counted enchantments). */
export function usesSpentAfterLongRest(usesSpent: number, proficientInEnchant: boolean): number {
  return Math.max(0, usesSpent - longRestRegain(proficientInEnchant));
}

/** Charge after a long rest: 1 or 2 uses' worth of charge, never above full. */
export function chargeAfterLongRest(
  charge: number,
  full: number,
  cost: number,
  proficientInEnchant: boolean,
): number {
  return Math.min(full, charge + cost * longRestRegain(proficientInEnchant));
}

/** Charge after a successful recharge: + the soul's value, never above full. */
export function chargeAfterRecharge(charge: number, full: number, soul: number): number {
  return Math.min(full, charge + soul);
}

/** Whether a soul gem can recharge this item: it is measured in charge. */
export function canRecharge(entry: CatalogEntry | undefined): boolean {
  return chargeOf(entry) !== null;
}

/** Why `soul` can't go into this gem, or null. */
export function soulProblem(gem: CatalogEntry, soul: number): string | null {
  if (gem.soulCapacity === null) return 'Only a soul gem holds a soul';
  if (!Number.isInteger(soul) || soul < 1) return 'Enter the soul value, a whole number above 0';
  if (soul > gem.soulCapacity) return `${gem.name} holds souls up to ${gem.soulCapacity}`;
  return null;
}
