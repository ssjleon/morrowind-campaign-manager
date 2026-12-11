/**
 * The Inventory tab's categories, search, filters, sort and pages. Pure (tested without
 * Angular). Works on inventory rows (logic/items.ts).
 */
import { hasKnownEffect, KnownEffect } from '../../../rules/alchemy';
import { CatalogPage, fold, pageOf } from '../../../rules/catalog';
import { InventoryRow } from './items';

export type InventoryTabId =
  'all' | 'weapons' | 'apparel' | 'potions' | 'scrolls' | 'ingredients' | 'misc';

export const INVENTORY_TABS: readonly { id: InventoryTabId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'weapons', label: 'Weapons' },
  { id: 'apparel', label: 'Apparel' },
  { id: 'potions', label: 'Potions & Poisons' },
  { id: 'scrolls', label: 'Scrolls' },
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'misc', label: 'Tools & Misc' },
];

export const INVENTORY_PAGE_SIZE = 20;

/** The category tab a row belongs to (besides All). Unknown items go to Tools & Misc. */
export function tabOf(row: InventoryRow): Exclude<InventoryTabId, 'all'> {
  switch (row.entry?.category) {
    case 'weapon':
    case 'ammunition':
      return 'weapons';
    case 'armor':
    case 'shield':
    case 'clothing':
      return 'apparel';
    case 'potion':
    case 'poison':
      return 'potions';
    case 'scroll':
      return 'scrolls';
    case 'ingredient':
      return 'ingredients';
    default:
      return 'misc';
  }
}

export interface InventoryFilters {
  search: string;
  equippedOnly: boolean;
  enchantedOnly: boolean;
  /** '' = any. */
  rarity: string;
  /** An ingredient effect to search for (known effects only); '' = any. */
  effect: string;
}

/** The effects of an ingredient row the character knows (the rest null, "???"). */
export type KnownEffectsOf = (row: InventoryRow) => KnownEffect[];

export type InventorySort = 'name' | 'value' | 'weight';

export function emptyInventoryFilters(): InventoryFilters {
  return { search: '', equippedOnly: false, enchantedOnly: false, rarity: '', effect: '' };
}

/** Enchanted: a bought or made enchantment (scrolls count as their own category). */
function isEnchanted(row: InventoryRow): boolean {
  return !!row.entry?.enchantment;
}

/**
 * Rows matching the search (every word in the name, the custom name or the base item's
 * name, accents ignored) and the filters. The effect search narrows ingredients only (other
 * rows are left alone) and looks only at the effects the character knows (`known`), so it
 * never reveals a "???".
 */
export function filterInventory(
  rows: readonly InventoryRow[],
  filters: InventoryFilters,
  known: KnownEffectsOf = () => [],
): InventoryRow[] {
  const words = fold(filters.search).split(/\s+/).filter(Boolean);
  const effect = filters.effect.trim();
  return rows.filter((row) => {
    if (effect && row.entry?.ingredientEffects && !hasKnownEffect(known(row), effect)) {
      return false;
    }
    if (filters.equippedOnly && !row.equipped) return false;
    if (filters.enchantedOnly && !isEnchanted(row)) return false;
    if (filters.rarity && row.entry?.rarity !== filters.rarity) return false;
    if (!words.length) return true;
    const text = fold(`${row.name} ${row.baseName ?? ''} ${row.entry?.baseName ?? ''}`);
    return words.every((w) => text.includes(w));
  });
}

/** How many rows each tab holds. */
export function tabCounts(rows: readonly InventoryRow[]): Record<InventoryTabId, number> {
  const counts = Object.fromEntries(INVENTORY_TABS.map((t) => [t.id, 0])) as Record<
    InventoryTabId,
    number
  >;
  for (const row of rows) {
    counts.all++;
    counts[tabOf(row)]++;
  }
  return counts;
}

/** The rows of one tab. */
export function inTab(rows: readonly InventoryRow[], tab: InventoryTabId): InventoryRow[] {
  return tab === 'all' ? [...rows] : rows.filter((r) => tabOf(r) === tab);
}

/**
 * By name; or by value (the catalog price of the whole row) or weight, highest first, with
 * unknown values last. Ties go by name.
 */
export function sortInventory(rows: readonly InventoryRow[], by: InventorySort): InventoryRow[] {
  const byName = (a: InventoryRow, b: InventoryRow) => a.name.localeCompare(b.name);
  if (by === 'name') return [...rows].sort(byName);
  const value = (r: InventoryRow): number | null =>
    by === 'value'
      ? r.entry?.price == null
        ? null
        : r.entry.price * r.quantity
      : Number(r.weight);
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return byName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va || byName(a, b);
  });
}

/** The rarities present, for the filter. */
export function rarityOptions(rows: readonly InventoryRow[]): string[] {
  const order = ['common', 'generic', 'unique', 'artifact'];
  const present = new Set<string>(rows.flatMap((r) => (r.entry ? [r.entry.rarity] : [])));
  return order.filter((r) => present.has(r));
}

export interface InventoryList {
  counts: Record<InventoryTabId, number>;
  /** Rows in the tab after search and filters, before paging. */
  total: number;
  page: CatalogPage<InventoryRow>;
}

/** Everything the tab shows: counts per tab (after search and filters) and the page. */
export function inventoryList(
  rows: readonly InventoryRow[],
  tab: InventoryTabId,
  filters: InventoryFilters,
  sort: InventorySort,
  page: number,
  known?: KnownEffectsOf,
): InventoryList {
  const matching = filterInventory(rows, filters, known);
  const shown = sortInventory(inTab(matching, tab), sort);
  return {
    counts: tabCounts(matching),
    total: shown.length,
    page: pageOf(shown, page, INVENTORY_PAGE_SIZE),
  };
}
