import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import {
  buildCatalog,
  CatalogFilters,
  emptyFilters,
  filterCatalog,
  filterOptions,
  indexCatalog,
  pageOf,
  parseUsesText,
  sortCatalog,
} from './catalog';

const weapons = weaponsJson as WeaponsData;
const armor = armorJson as ArmorData;
const items = itemsJson as unknown as ItemsData;
const entries = buildCatalog(weapons, armor, items);
const catalog = indexCatalog(entries);
const get = (id: string) => catalog.get(id)!;
const filters = (patch: Partial<CatalogFilters>): CatalogFilters => ({
  ...emptyFilters(),
  ...patch,
});

describe('buildCatalog', () => {
  it('merges weapons, ammunition, armor pieces, shields and items.json', () => {
    const plainArmor = armor.armorSets.reduce((n, s) => n + s.pieces.length, 0);
    expect(entries.length).toBe(
      weapons.weapons.length +
        weapons.ammunition.length +
        plainArmor +
        armor.shields.length +
        items.items.length,
    );
  });

  it('gives every entry its own id', () => {
    expect(catalog.size).toBe(entries.length);
  });

  it('without items.json holds only the plain gear', () => {
    const plain = buildCatalog(weapons, armor, null);
    expect(plain.some((e) => e.id === 'firebite-club')).toBe(false);
    expect(plain.some((e) => e.id === 'iron-longsword')).toBe(true);
  });

  it('names armor pieces setId:slot, the form baseItem uses', () => {
    expect(get('iron:cuirass')).toMatchObject({
      category: 'armor',
      armor: { slot: 'cuirass', pieces: 1, type: 'Heavy', armorPoints: 9 },
    });
  });

  it('gives an enchanted weapon its base weapon stats (Firebite Club on a Chitin Club)', () => {
    const club = get('firebite-club');
    expect(club.weapon).toMatchObject({
      id: 'firebite-club',
      name: 'Firebite Club',
      damageDie: '1d4',
      hands: 1,
      skill: 'Blunt Weapon',
      silverGrade: true,
    });
    expect(club.baseName).toBe('Chitin Club');
    expect(club.weight).toBe(6);
    expect(club.price).toBe(106);
    expect(club.enchantment).toMatchObject({
      kind: 'strikes',
      uses: 10,
      charge: 10,
      costPerUse: 1,
    });
  });

  it('builds an artifact weapon from its type plus its damage bonus (Scourge: a mace + 4)', () => {
    const scourge = get('scourge');
    expect(scourge.weapon).toMatchObject({ type: 'Mace', materialBonus: 4, skill: 'Blunt Weapon' });
    expect(scourge.keyStat).toMatch(/\+ 4$/);
  });

  it("reads charge and cost from a unique item's uses text (Scourge: 5 (300/60))", () => {
    expect(get('scourge').enchantment).toMatchObject({
      uses: 5,
      charge: 300,
      costPerUse: 60,
      usesText: '5 (300/60)',
    });
  });

  it('counts a pair of gauntlets as two pieces', () => {
    expect(get('fists-of-randagulf-pair').armor).toMatchObject({ slot: 'gauntlet', pieces: 2 });
  });

  it("gives soul gems their capacity, and Azura's Star a Grand soul that is reused", () => {
    expect(get('petty-soul-gem')).toMatchObject({ soulCapacity: 30, reusableGem: false });
    expect(get('azuras-star')).toMatchObject({ soulCapacity: 600, reusableGem: true, price: null });
  });

  it('keeps the scroll fields and stacks scrolls, potions and ammunition', () => {
    expect(get('scroll-of-burden')).toMatchObject({
      stackable: true,
      school: 'Alteration',
      spellLevel: 'Novice',
      scroll: { spellId: 'burden', readDC: 10, saveDC: 13, spellAttack: 5 },
    });
    expect(get('bargain-restore-health').stackable).toBe(true);
    expect(get('iron-longsword').stackable).toBe(false);
  });
});

describe('parseUsesText', () => {
  it('reads "10 (1,500/150)" with thousands separators', () => {
    expect(parseUsesText('10 (1,500/150)')).toEqual({ charge: 1500, costPerUse: 150 });
  });

  it('gives null for a dash or text without numbers', () => {
    expect(parseUsesText('—')).toBeNull();
    expect(parseUsesText('unlimited')).toBeNull();
  });
});

describe('filterCatalog', () => {
  it('finds by name as you type, any word order, ignoring case', () => {
    const found = filterCatalog(entries, filters({ search: 'LONGSWORD iron' }));
    expect(found.map((e) => e.id)).toContain('iron-longsword');
    expect(found.every((e) => /iron/i.test(e.name) && /longsword/i.test(e.name))).toBe(true);
  });

  it('filters by category', () => {
    const scrolls = filterCatalog(entries, filters({ category: 'scroll' }));
    expect(scrolls.length).toBe(items.items.filter((i) => i.category === 'scroll').length);
  });

  it('filters by weapon skill, armor type, slot and material', () => {
    expect(
      filterCatalog(entries, filters({ skill: 'Blunt Weapon' })).every(
        (e) => e.skill === 'Blunt Weapon',
      ),
    ).toBe(true);
    const lightHelms = filterCatalog(
      entries,
      filters({ category: 'armor', armorType: 'Light', slot: 'Helm' }),
    );
    expect(lightHelms.length).toBeGreaterThan(0);
    expect(lightHelms.every((e) => e.armor?.type === 'Light' && e.armor.slot === 'helm')).toBe(
      true,
    );
    expect(
      filterCatalog(entries, filters({ category: 'weapon', material: 'Chitin' })).map((e) => e.id),
    ).toContain('chitin-club');
  });

  it('filters by rarity, potion quality, school and spell level', () => {
    expect(filterCatalog(entries, filters({ rarity: 'artifact' })).map((e) => e.id)).toContain(
      'azuras-star',
    );
    const bargain = filterCatalog(entries, filters({ category: 'potion', quality: 'Bargain' }));
    expect(bargain.map((e) => e.id)).toContain('bargain-restore-health');
    expect(bargain.every((e) => e.quality === 'Bargain')).toBe(true);
    const novice = filterCatalog(
      entries,
      filters({ category: 'scroll', school: 'Alteration', spellLevel: 'Novice' }),
    );
    expect(novice.map((e) => e.id)).toContain('scroll-of-burden');
    expect(novice.map((e) => e.id)).not.toContain('scroll-of-crushing-burden-touch');
  });

  it('filters by price range, leaving out items without a price', () => {
    const cheap = filterCatalog(entries, filters({ minPrice: 5, maxPrice: 6 }));
    expect(cheap.length).toBeGreaterThan(0);
    expect(cheap.every((e) => e.price !== null && e.price >= 5 && e.price <= 6)).toBe(true);
    expect(
      filterCatalog(entries, filters({ minPrice: 0 })).some((e) => e.id === 'azuras-star'),
    ).toBe(false);
  });

  it('with no filters returns everything', () => {
    expect(filterCatalog(entries, emptyFilters()).length).toBe(entries.length);
  });
});

describe('sortCatalog', () => {
  const some = [get('iron-longsword'), get('azuras-star'), get('chitin-club')];

  it('sorts by name', () => {
    expect(sortCatalog(some, 'name').map((e) => e.name)).toEqual([
      "Azura's Star",
      'Chitin Club',
      'Iron Longsword',
    ]);
  });

  it('sorts cheapest first, items without a price last', () => {
    expect(sortCatalog(some, 'price').map((e) => e.id)).toEqual([
      'chitin-club',
      'iron-longsword',
      'azuras-star',
    ]);
  });

  it('sorts lightest first, items without a weight last', () => {
    expect(sortCatalog(some, 'weight').at(-1)!.id).toBe('azuras-star');
  });
});

describe('pageOf', () => {
  it('cuts 50 per page and clamps the page number', () => {
    const list = entries.slice(0, 120);
    expect(pageOf(list, 0)).toMatchObject({ page: 0, pages: 3 });
    expect(pageOf(list, 0).items.length).toBe(50);
    expect(pageOf(list, 2).items.length).toBe(20);
    expect(pageOf(list, 9).page).toBe(2);
    expect(pageOf([], 0)).toEqual({ items: [], page: 0, pages: 1 });
  });
});

describe('filterOptions', () => {
  it('lists the values found, sorted and without duplicates', () => {
    const potions = entries.filter((e) => e.category === 'potion');
    const qualities = filterOptions(potions, 'quality');
    expect(qualities).toContain('Bargain');
    expect(new Set(qualities).size).toBe(qualities.length);
  });
});
