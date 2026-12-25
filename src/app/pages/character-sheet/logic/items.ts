/** How inventory entries are shown: grouped rows with names and details. Pure. */
import { InventoryItem, WithId } from '../../../models';
import { CatalogEntry, CatalogIndex, CATEGORY_LABEL } from '../../../rules/catalog';
import { itemUses, ItemUses } from '../../../rules/enchantment';
import { Durability, durabilityOf, toolUses } from '../../../rules/durability';
import { canEquip, entryOf, usableProblem } from '../../../rules/equipment';
import { shotCount } from '../../../rules/ammunition';
import { Proficiencies } from '../../../rules/proficiencies';

/** One line of the inventory: a single document, or a stack of identical ones. */
export interface InventoryRow {
  /** The document id, or "group:..." for a stack of several documents. */
  key: string;
  entry: CatalogEntry | undefined;
  name: string;
  /** A player-made item: the base item it was made from ("Expensive Ring"); else null. */
  baseName: string | null;
  detail: string;
  /** An item the DM made ("Custom"). */
  custom: boolean;
  /** The documents in this row, largest quantity first (taken from in that order). */
  docs: WithId<InventoryItem>[];
  quantity: number;
  /** Arrows, bolts and thrown weapons used since the last pickup (not in `quantity`). */
  shot: number;
  /** Total weight with one decimal at most. */
  weight: string;
  equippable: boolean;
  equipped: boolean;
  /** Why the class can't use it (it can still be carried); null when it can. */
  unusable: string | null;
  /** Charge and uses, or a uses counter; null when the enchantment isn't counted. */
  uses: ItemUses | null;
  /** Weapons, armor and shields; null for everything else. */
  durability: Durability | null;
  /** A repair tool's, lockpick's or probe's uses (of the one in use, on a stack). */
  toolUses: { left: number; max: number } | null;
  /** A filled soul gem's soul. */
  soul: number | null;
}

/**
 * A document joins its catalog id's group when nothing about it is its own: unequipped,
 * full (no uses spent, no charge spent, not damaged), no soul in it and not player-made. Anything else
 * stays a row of its own.
 */
function isPlain(item: InventoryItem): boolean {
  return (
    !item.equipped &&
    item.usesSpent === 0 &&
    item.charge === null &&
    item.soul === null &&
    item.durability === undefined &&
    item.customEnchantment === null &&
    item.brew === null
  );
}

/** The same content written the same way (Firestore returns map keys in its own order). */
function contentKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(contentKey).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${k}:${contentKey(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? '';
}

/** What a plain document stacks with: its Armory item, or an identical custom item. */
function groupKey(item: InventoryItem): string {
  return `group:${item.custom ? contentKey(item.custom) : item.catalogId}`;
}

/** Which stack a document belongs to; the same key for all of them, however many there are. */
export function stackKey(item: WithId<InventoryItem>): string {
  return isPlain(item) ? groupKey(item) : item.id;
}

/**
 * What a thrown weapon in hand is thrown from: its own document first, then the unequipped
 * pieces of the same kind.
 */
export function thrownDocs(
  items: readonly WithId<InventoryItem>[],
  held: WithId<InventoryItem>,
): WithId<InventoryItem>[] {
  const key = stackKey({ ...held, equipped: false });
  return [held, ...items.filter((i) => i.id !== held.id && stackKey(i) === key)];
}

/** The item's display name; a clear placeholder when the catalog doesn't have it (yet). */
export function entryName(entry: CatalogEntry | undefined): string {
  return entry?.name ?? 'Unknown item';
}

/** A short line under the name: what the item is and does. */
export function entryDetail(entry: CatalogEntry | undefined): string {
  if (!entry) return '';
  const parts = [CATEGORY_LABEL[entry.category]];
  if (entry.weapon) {
    parts.push(
      entry.weapon.skill,
      entry.keyStat,
      entry.weapon.hands === 2 ? 'two-handed' : 'one-handed',
    );
  } else if (entry.armor) {
    parts.push(entry.armor.type ?? 'not armor', entry.keyStat);
  } else if (entry.shield) {
    parts.push(entry.shield.type, entry.keyStat);
  } else if (entry.keyStat) {
    parts.push(entry.keyStat);
  }
  return parts.join(' · ');
}

function round1(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** The inventory as rows: equipped first, then by name; identical plain items stacked. */
export function inventoryRows(
  items: readonly WithId<InventoryItem>[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): InventoryRow[] {
  const groups = new Map<string, WithId<InventoryItem>[]>();
  for (const item of items) {
    const key = stackKey(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()]
    .map(([key, docs]): InventoryRow => {
      const sorted = [...docs].sort((a, b) => b.quantity - a.quantity);
      const first = sorted[0];
      const entry = entryOf(first, catalog);
      const quantity = sorted.reduce((sum, d) => sum + d.quantity, 0);
      return {
        key:
          sorted.length === 1
            ? first.id
            : first.custom
              ? `group:${sorted.map((d) => d.id).sort()[0]}`
              : key,
        entry,
        name: entryName(entry),
        baseName:
          (first.customEnchantment || first.brew) && entry?.id.startsWith('custom:')
            ? entry.baseName
            : null,
        detail: entryDetail(entry),
        custom: !!first.custom,
        docs: sorted,
        quantity,
        shot: shotCount(sorted),
        weight: round1((entry?.weight ?? 0) * quantity),
        equippable: canEquip(entry) && (first.equipped || quantity > 0),
        equipped: first.equipped,
        unusable: entry && profs && canEquip(entry) ? usableProblem(entry, profs) : null,
        uses: itemUses(entry, first),
        durability: durabilityOf(entry, first),
        toolUses: toolUses(entry, first),
        soul: first.soul,
      };
    })
    .sort((a, b) => Number(b.equipped) - Number(a.equipped) || a.name.localeCompare(b.name));
}

/** Potions are drunk, poisons applied to a weapon, ingredients eaten. */
export function useVerb(entry: CatalogEntry): { button: string; past: string } | null {
  switch (entry.category) {
    case 'potion':
      return { button: 'Drink', past: 'drank' };
    case 'poison':
      return { button: 'Apply', past: 'applied' };
    case 'ingredient':
      return { button: 'Eat', past: 'ate' };
    default:
      return null;
  }
}
