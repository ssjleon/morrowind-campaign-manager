/**
 * Durability of weapons, armor and shields (Armory, "Repairing Weapons and Armor"). Pure.
 *
 * - It only goes down from effects that eat gear (Armor Eater and Weapon Eater 100, a
 *   Disintegrate enchantment 2d10 × 10), never from normal hits.
 * - Damaged (above 0): works normally. Broken (0): unequipped and unusable until repaired.
 * - An owned item stores its current durability only while it is below full (missing = full).
 * - Thrown weapons and ammunition have none, and neither do artifacts without a base item
 *   (the Armory: they can't be damaged).
 */
import { InventoryItem, InventoryItemChange, WithId } from '../models';
import type { CatalogEntry } from './catalog';

/** Armor Eater and Weapon Eater (Spellbook): 100 points each. */
export const EATER_DAMAGE = 100;

/** Disintegrate enchantments: 2d10 × 10. */
export const DISINTEGRATE = { count: 2, sides: 10, times: 10 } as const;

/** An Armorer check of 9 or less restores nothing. */
export const REPAIR_FAIL_MAX = 9;

export interface Durability {
  current: number;
  full: number;
  /** At 0: it can't be worn or held until it is repaired. */
  broken: boolean;
}

/** The item's durability; null for items without one. */
export function durabilityOf(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'durability'>,
): Durability | null {
  const full = entry?.durability;
  if (!full) return null;
  const current = Math.min(Math.max(0, item.durability ?? full), full);
  return { current, full, broken: current === 0 };
}

export function isBroken(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'durability'>,
): boolean {
  return durabilityOf(entry, item)?.broken ?? false;
}

/** What to store: null (no field) when full. */
export function durabilityChange(current: number, full: number): InventoryItemChange {
  return { durability: current >= full ? null : current };
}

/** Durability after losing `amount`, never below `floor` (Stronghold Smith: 1 for armor). */
export function damageDurability(current: number, amount: number, floor = 0): number {
  return Math.max(Math.min(floor, current), current - amount);
}

/**
 * Durability a repair restores: the Armorer check × the tool's multiplier; nothing on 9 or
 * less, unless the checks never fail (Armor Training: then at least 1 × the multiplier).
 */
export function repairAmount(check: number, multiplier: number, neverFails = false): number {
  if (check <= REPAIR_FAIL_MAX && !neverFails) return 0;
  return Math.max(1, check) * multiplier;
}

/** Repairs never go above the full durability. */
export function afterRepair(current: number, full: number, restored: number): number {
  return Math.min(full, current + restored);
}

/** A smith: price × the missing fraction ÷ 4, rounded up (a broken item: a quarter). */
export function smithCost(price: number, current: number, full: number): number {
  return Math.ceil((price * (full - current)) / (4 * full));
}

/** A repair tool's, lockpick's or probe's uses; on a stack, those of the one in use. Else null. */
export function toolUses(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'usesSpent'>,
): { left: number; max: number } | null {
  const max = entry?.repairTool?.uses ?? entry?.pick?.uses;
  return max ? { left: Math.max(1, max - item.usesSpent), max } : null;
}

/**
 * One use of a repair tool, lockpick or probe. At its last use the tool breaks: one goes off the stack (the
 * next one is unused), or the document is removed.
 */
export function spendToolUse(
  tool: WithId<InventoryItem>,
  max: number,
): {
  /** Uses left on this tool. */
  left: number;
  update: { id: string; change: InventoryItemChange }[];
  remove: string[];
} {
  const left = Math.max(0, max - tool.usesSpent - 1);
  if (left > 0) {
    const change = { usesSpent: tool.usesSpent + 1 };
    return { left, update: [{ id: tool.id, change }], remove: [] };
  }
  if (tool.quantity > 1) {
    const change = { quantity: tool.quantity - 1, usesSpent: 0 };
    return { left, update: [{ id: tool.id, change }], remove: [] };
  }
  return { left, update: [], remove: [tool.id] };
}
