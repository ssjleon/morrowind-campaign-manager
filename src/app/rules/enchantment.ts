/**
 * Enchantment uses and recharging (Armory, "Charge and uses" and "Recharging"). Pure.
 *
 * - Strikes and Used enchantments spend one use each time; Constant ones never run out.
 * - Enchanted ammunition has no charges: it goes off once, on a hit, and the shot is spent.
 * - A long rest gives each enchanted item 1 use back, or 2 if the one carrying it is
 *   proficient in Enchant (never above its full uses). A short rest gives nothing.
 * - A filled soul gem restores charge equal to the soul's value on a DC 10 Enchant check
 *   (never above full charge). Uses = charge ÷ cost per use, rounded down. Either way the
 *   gem is used up, except Azura's Star (emptied instead).
 */
import { CatalogEntry } from './catalog';

/** The Enchant check to recharge an item with a soul gem. */
export const RECHARGE_DC = 10;

/** The item's full uses when they are counted; null when they aren't (constant, ammunition). */
export function maxUses(entry: CatalogEntry | undefined): number | null {
  const e = entry?.enchantment;
  if (!entry || !e || entry.category === 'ammunition') return null;
  if (e.kind !== 'strikes' && e.kind !== 'used') return null;
  return e.uses && e.uses > 0 ? e.uses : null;
}

/** Uses left, from the uses spent (never below 0). */
export function usesLeft(max: number, usesSpent: number): number {
  return Math.max(0, max - usesSpent);
}

/** Uses regained after a long rest: 1, or 2 when proficient in Enchant. */
export function longRestRegain(proficientInEnchant: boolean): number {
  return proficientInEnchant ? 2 : 1;
}

/** usesSpent after a long rest. */
export function usesSpentAfterLongRest(usesSpent: number, proficientInEnchant: boolean): number {
  return Math.max(0, usesSpent - longRestRegain(proficientInEnchant));
}

/** Whether a soul gem can recharge this item: counted uses and a known cost per use. */
export function canRecharge(entry: CatalogEntry | undefined): boolean {
  return maxUses(entry) !== null && !!entry?.enchantment?.costPerUse;
}

/**
 * Uses a soul of `soul` gives back: floor(soul ÷ cost per use), but never more than were
 * spent. 0 when the item can't be recharged.
 */
export function rechargeRegain(entry: CatalogEntry, usesSpent: number, soul: number): number {
  const cost = entry.enchantment?.costPerUse;
  if (!canRecharge(entry) || !cost) return 0;
  return Math.min(usesSpent, Math.floor(soul / cost));
}

/** Why `soul` can't go into this gem, or null. */
export function soulProblem(gem: CatalogEntry, soul: number): string | null {
  if (gem.soulCapacity === null) return 'Only a soul gem holds a soul';
  if (!Number.isInteger(soul) || soul < 1) return 'Enter the soul value, a whole number above 0';
  if (soul > gem.soulCapacity) return `${gem.name} holds souls up to ${gem.soulCapacity}`;
  return null;
}
