/**
 * Damaging and repairing gear (Armory, "Repairing Weapons and Armor"). Each action returns
 * the writes of one batch with its journal line, or a problem. The numbers come from
 * rules/durability.ts. Pure.
 */
import { checkLine, InventoryItem, WeaponPoison, WithId } from '../../../models';
import { CatalogEntry } from '../../../rules/catalog';
import {
  afterRepair,
  damageDurability,
  durabilityChange,
  durabilityOf,
  repairAmount,
  smithCost,
  spendToolUse,
} from '../../../rules/durability';
import { withoutPoison } from '../../../rules/poisons';
import { LogLine } from './actions';
import { InventoryCommit, InventoryResult } from './armory-actions';
import type { RepairView } from './derive';

/** The most one action can take off; the book's highest durability is 9,000. */
export const MAX_DURABILITY_DAMAGE = 10000;

function itemLine(text: string, detail: string | null = null): LogLine {
  return { kind: 'item', text, detail, flag: null };
}

/** Stronghold Smith protects armor pieces, not weapons or shields (decided). */
export function floorFor(
  entry: CatalogEntry | undefined,
  repair: RepairView,
): RepairView['armorFloor'] {
  return entry?.armor ? repair.armorFloor : null;
}

/**
 * Lowers an item's durability. At 0 it breaks: an equipped item is unequipped in the same
 * batch (a poison on the weapon is wiped off, as when sheathing it). Its enchantment and
 * charge stay.
 */
export function damageItem(input: {
  entry: CatalogEntry;
  item: WithId<InventoryItem>;
  amount: number;
  /** What did it: "Armor Eater", "Disintegrate: (7 + 4) × 10"; null when just typed. */
  source: string | null;
  repair: RepairView;
  poisons: Record<string, WeaponPoison>;
  characterName: string;
}): InventoryResult {
  const { entry, item, amount } = input;
  const now = durabilityOf(entry, item);
  if (!now) return { problem: `${entry.name} has no durability` };
  if (now.broken) return { problem: `${entry.name} is already broken` };
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_DURABILITY_DAMAGE) {
    return { problem: `Enter a whole number from 1 to ${MAX_DURABILITY_DAMAGE}` };
  }
  const floor = floorFor(entry, input.repair);
  const left = damageDurability(now.current, amount, floor?.value);
  if (left === now.current) {
    return { problem: `${floor!.label}: ${entry.name} stays at ${left} durability` };
  }
  const from = input.source ? ` (${input.source})` : '';
  const broke = left === 0;
  const held = floor && left > now.current - amount ? `, held there by ${floor.label}` : '';
  const poison = broke ? input.poisons[item.id] : undefined;
  const after = broke
    ? `: it broke${item.equipped ? ' and is unequipped' : ''}${poison ? `; the ${poison.name} on it is wiped off` : ''}`
    : `: ${left}/${now.full}${held}`;
  return {
    commit: {
      update: [
        {
          id: item.id,
          change: {
            ...durabilityChange(left, now.full),
            ...(broke && item.equipped ? { equipped: false } : {}),
          },
        },
      ],
      ...(poison ? { poisons: withoutPoison(input.poisons, item.id) } : {}),
      log: itemLine(
        `${input.characterName}'s ${entry.name} lost ${now.current - left} durability${from}${after}`,
      ),
    },
  };
}

/** Why this item can't be repaired, or null. */
export function repairProblem(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'durability'>,
): string | null {
  const now = durabilityOf(entry, item);
  if (!now) return `${entry?.name ?? 'This item'} has no durability`;
  return now.current >= now.full ? `${entry!.name} isn't damaged` : null;
}

/**
 * Repairing it yourself with the Armorer check already rolled: the durability and one use of
 * the tool in one batch, success or not. With Armor Training the check never fails, and
 * `shortRest` spends no use.
 */
export function repairItem(input: {
  entry: CatalogEntry;
  item: WithId<InventoryItem>;
  tool: CatalogEntry;
  toolDoc: WithId<InventoryItem>;
  /** The Armorer check's total. */
  check: number;
  shortRest: boolean;
  repair: RepairView;
  characterName: string;
}): { commit: InventoryCommit; restored: number } | { problem: string } {
  const { entry, item, tool, check } = input;
  const problem = repairProblem(entry, item);
  if (problem) return { problem };
  if (!tool.repairTool) return { problem: `${tool.name} isn't a repair tool` };
  const now = durabilityOf(entry, item)!;
  const { multiplier, uses } = tool.repairTool;
  const amount = repairAmount(check, multiplier, !!input.repair.neverFails);
  const after = afterRepair(now.current, now.full, amount);
  const free = input.shortRest ? input.repair.freeOnShortRest : null;
  const spent = free ? null : spendToolUse(input.toolDoc, uses);
  const toolText = spent
    ? spent.left > 0
      ? `${spent.left} of ${uses} uses left`
      : `the ${tool.name} is used up`
    : `no use spent, ${free}`;
  const rolled = check < 1 && amount > 0 ? `${check}, counts as 1` : `${check}`;
  const text = amount
    ? `${input.characterName} repaired ${entry.name} with ${tool.name}: ${rolled} × ${multiplier} = ${amount}, durability ${now.current} → ${after}/${now.full} (${toolText})`
    : `${input.characterName} failed to repair ${entry.name} with ${tool.name}: ${check} is too low, durability stays ${now.current}/${now.full} (${toolText})`;
  return {
    restored: after - now.current,
    commit: {
      update: [
        ...(amount ? [{ id: item.id, change: durabilityChange(after, now.full) }] : []),
        ...(spent?.update ?? []),
      ],
      remove: spent?.remove ?? [],
      log: checkLine(text),
    },
  };
}

/** What a smith asks to restore the item to full; null without a price or damage. */
export function smithPrice(
  entry: CatalogEntry | undefined,
  item: Pick<InventoryItem, 'durability'>,
  price: number | null,
): number | null {
  const now = durabilityOf(entry, item);
  if (!now || now.current >= now.full || price === null) return null;
  return smithCost(price, now.current, now.full);
}

/** A smith restores the item to full: the item and the gold in one batch. */
export function paySmith(input: {
  entry: CatalogEntry;
  item: WithId<InventoryItem>;
  /** The item's list price (a homemade item: its base item's). */
  price: number | null;
  gold: number;
  characterName: string;
}): InventoryResult {
  const { entry, item, gold } = input;
  const problem = repairProblem(entry, item);
  if (problem) return { problem };
  const cost = smithPrice(entry, item, input.price);
  if (cost === null) return { problem: `${entry.name} has no price` };
  if (cost > gold) return { problem: `Not enough gold: costs ${cost}, you have ${gold}` };
  const now = durabilityOf(entry, item)!;
  return {
    commit: {
      update: [{ id: item.id, change: durabilityChange(now.full, now.full) }],
      gold: gold - cost,
      log: itemLine(
        `${input.characterName} paid a smith ${cost} gold to repair ${entry.name}: durability ${now.current} → ${now.full}/${now.full}`,
      ),
    },
  };
}
