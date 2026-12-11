import { knownEffects } from '../../../rules/alchemy';
import {
  emptyInventoryFilters,
  filterInventory,
  inventoryList,
  rarityOptions,
  sortInventory,
  tabCounts,
  tabOf,
} from './inventory-filter';
import { InventoryRow } from './items';
import { inventoryRows } from './items';
import { fullCatalog, item } from './testing';

const rows = inventoryRows(
  [
    item('iron-longsword', { equipped: true }),
    item('firebite-club'),
    item('arrow-of-wasting-flame', { quantity: 10 }),
    item('steel:cuirass'),
    item('standard-restore-health', { quantity: 2 }),
    item('scroll-of-firebite'),
    item('alit-hide', { quantity: 3 }),
    item('apprentices-mortar-and-pestle'),
  ],
  fullCatalog,
);
const names = (list: { name: string }[]) => list.map((r) => r.name);

describe('inventory categories', () => {
  it('puts each item in its tab (weapons with ammunition, armor in apparel...)', () => {
    const byName = Object.fromEntries(rows.map((r) => [r.name, tabOf(r)]));
    expect(byName).toEqual({
      'Iron Longsword': 'weapons',
      'Firebite Club': 'weapons',
      'Arrow of Wasting Flame': 'weapons',
      'Steel Cuirass': 'apparel',
      'Standard Restore Health': 'potions',
      'Scroll of Firebite': 'scrolls',
      'Alit Hide': 'ingredients',
      "Apprentice's Mortar and Pestle": 'misc',
    });
  });

  it('counts the rows of each tab', () => {
    expect(tabCounts(rows)).toEqual({
      all: 8,
      weapons: 3,
      apparel: 1,
      potions: 1,
      scrolls: 1,
      ingredients: 1,
      misc: 1,
    });
  });
});

describe('search and filters', () => {
  const none = emptyInventoryFilters();

  it('searches the name, accents and case ignored', () => {
    expect(names(filterInventory(rows, { ...none, search: 'FIRE' }))).toEqual([
      'Firebite Club',
      'Scroll of Firebite',
    ]);
  });

  it('keeps equipped or enchanted items only', () => {
    expect(names(filterInventory(rows, { ...none, equippedOnly: true }))).toEqual([
      'Iron Longsword',
    ]);
    expect(names(filterInventory(rows, { ...none, enchantedOnly: true }))).toEqual([
      'Arrow of Wasting Flame',
      'Firebite Club',
    ]);
  });

  it('filters by rarity, offering only the ones present', () => {
    expect(rarityOptions(rows)).toEqual(['common', 'generic']);
    expect(names(filterInventory(rows, { ...none, rarity: 'generic' }))).toEqual([
      'Arrow of Wasting Flame',
      'Firebite Club',
    ]);
  });

  describe('by ingredient effect', () => {
    // Alit Hide: Drain Intelligence (training), Resist Poison, Telekinesis (hidden), Detect Animal.
    const known = (count: number) => (row: InventoryRow) =>
      knownEffects(row.entry!.id, row.entry!.ingredientEffects ?? [], count, {});
    const ingredients = (effect: string, count: number) =>
      names(filterInventory(rows, { ...none, effect }, known(count))).filter(
        (n) => n === 'Alit Hide',
      );

    it('finds an ingredient by an effect the character knows', () => {
      expect(ingredients('drain intel', 1)).toEqual(['Alit Hide']);
    });

    it('never finds it by an effect still hidden as ???', () => {
      expect(ingredients('Telekinesis', 1)).toEqual([]);
      expect(ingredients('Telekinesis', 3)).toEqual(['Alit Hide']);
    });

    it('leaves the other items alone', () => {
      const list = filterInventory(rows, { ...none, effect: 'Telekinesis' }, known(1));
      expect(list.length).toBe(rows.length - 1);
    });
  });
});

describe('sorting and paging', () => {
  it('sorts by name, or by value and weight highest first', () => {
    const weapons = rows.filter((r) => tabOf(r) === 'weapons');
    expect(names(sortInventory(weapons, 'name'))).toEqual([
      'Arrow of Wasting Flame',
      'Firebite Club',
      'Iron Longsword',
    ]);
    const byWeight = sortInventory(weapons, 'weight');
    expect(Number(byWeight[0].weight)).toBeGreaterThanOrEqual(Number(byWeight[1].weight));
  });

  it('pages 20 rows at a time, counts after the filters', () => {
    const many = inventoryRows(
      Array.from({ length: 25 }, (_, i) =>
        item(i % 2 ? 'iron-longsword' : 'iron-dagger', { equipped: true }),
      ),
      fullCatalog,
    );
    const list = inventoryList(many, 'all', emptyInventoryFilters(), 'name', 1);
    expect(list.total).toBe(25);
    expect(list.page.items).toHaveLength(5);
    expect(list.page.pages).toBe(2);
    const none = inventoryList(
      rows,
      'all',
      { ...emptyInventoryFilters(), search: 'zzz' },
      'name',
      0,
    );
    expect(none.counts.all).toBe(0);
  });
});
