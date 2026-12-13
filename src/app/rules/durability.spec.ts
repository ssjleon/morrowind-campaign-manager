import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { item } from '../pages/character-sheet/logic/testing';
import { buildCatalog, indexCatalog } from './catalog';
import {
  afterRepair,
  damageDurability,
  durabilityChange,
  durabilityOf,
  isBroken,
  repairAmount,
  smithCost,
  spendToolUse,
  toolUses,
} from './durability';
import { equipProblem, equippedEntries } from './equipment';

const items = (itemsJson as unknown as ItemsData).items;
const entries = buildCatalog(
  weaponsJson as WeaponsData,
  armorJson as ArmorData,
  itemsJson as unknown as ItemsData,
);
const catalog = indexCatalog(entries);
const gear = entries.filter((e) => e.weapon || e.armor || e.shield);

describe('durability in the catalog', () => {
  it('every plain weapon, armor piece and shield has one, except thrown weapons', () => {
    const without = gear.filter((e) => !e.baseName && e.rarity === 'common' && !e.durability);
    expect(without.length).toBe(13);
    expect(without.every((e) => e.weapon?.properties.includes('Thrown'))).toBe(true);
    expect(catalog.get('steel:cuirass')!.durability).toBe(450);
    expect(catalog.get('iron-longsword')!.durability).toBe(800);
  });

  it("enchanted and unique items have their base item's", () => {
    for (const i of items) {
      if (!('baseItem' in i) || !i.baseItem || i.category === 'clothing') continue;
      expect(catalog.get(i.id)!.durability, i.id).toBe(catalog.get(i.baseItem)!.durability);
    }
  });

  it('artifacts without a base item and the cloth bracer have none; Telvanni helms are Chitin', () => {
    const noBase = items.filter(
      (i) =>
        ['weapon', 'armor', 'shield'].includes(i.category) &&
        !(i as { baseItem?: string }).baseItem,
    );
    const helms = noBase.filter((i) => (i as { baseNote?: string }).baseNote?.includes('Telvanni'));
    expect(helms.length).toBe(8);
    const chitin = catalog.get('chitin:helm')!.durability;
    for (const h of helms) expect(catalog.get(h.id)!.durability, h.id).toBe(chitin);
    const rest = noBase.filter((i) => !helms.includes(i));
    expect(rest.length).toBe(36);
    for (const r of rest) expect(catalog.get(r.id)!.durability, r.id).toBeNull();
  });

  it("repair tools match the book's table", () => {
    const tools = entries.filter((e) => e.repairTool);
    expect(
      tools.map((t) => [t.name, t.repairTool!.multiplier, t.repairTool!.uses, t.price]),
    ).toEqual([
      ['Repair Prongs', 5, 25, 6],
      ["Apprentice's Armorer's Hammer", 8, 20, 10],
      ["Journeyman's Armorer's Hammer", 10, 20, 20],
      ["Master's Armorer's Hammer", 13, 10, 50],
      ["Grandmaster's Armorer's Hammer", 17, 10, 100],
      ["Sirollus Saccus' Hammer", 20, 10, 200],
    ]);
  });
});

describe('durabilityOf', () => {
  const cuirass = catalog.get('steel:cuirass');
  it('is full when nothing is stored, and broken at 0', () => {
    expect(durabilityOf(cuirass, item('steel:cuirass'))).toEqual({
      current: 450,
      full: 450,
      broken: false,
    });
    expect(isBroken(cuirass, { durability: 0 })).toBe(true);
    expect(isBroken(cuirass, { durability: 1 })).toBe(false);
    expect(durabilityOf(catalog.get('steel-dart'), {})).toBeNull();
    expect(durabilityOf(undefined, {})).toBeNull();
  });

  it('stores only what is below full', () => {
    expect(durabilityChange(350, 450)).toEqual({ durability: 350 });
    expect(durabilityChange(450, 450)).toEqual({ durability: null });
  });

  it('a broken item never counts as equipped and cannot be equipped', () => {
    const broken = item('steel:cuirass', { durability: 0, equipped: true });
    expect(equippedEntries([broken], catalog)).toEqual([]);
    expect(equipProblem([broken], broken, catalog)).toBe('Broken: repair it first');
    const damaged = item('steel:cuirass', { durability: 1 });
    expect(equipProblem([damaged], damaged, catalog)).toBeNull();
  });
});

describe('damage and repair', () => {
  it('lowers to 0, or to the floor', () => {
    expect(damageDurability(450, 100)).toBe(350);
    expect(damageDurability(50, 100)).toBe(0);
    expect(damageDurability(50, 100, 1)).toBe(1);
    expect(damageDurability(0, 100, 1)).toBe(0);
  });

  it("the book's example: 17 with a Journeyman's hammer restores 170, up to full", () => {
    expect(repairAmount(17, 10)).toBe(170);
    expect(afterRepair(350, 450, 170)).toBe(450);
    expect(afterRepair(100, 450, 170)).toBe(270);
  });

  it('fails on 9 or less, unless checks never fail', () => {
    expect(repairAmount(9, 10)).toBe(0);
    expect(repairAmount(10, 10)).toBe(100);
    expect(repairAmount(9, 10, true)).toBe(90);
    expect(repairAmount(-2, 10, true)).toBe(10);
  });

  it('a smith: 1,000 gold at half is 125, broken a quarter, rounded up', () => {
    expect(smithCost(1000, 500, 1000)).toBe(125);
    expect(smithCost(1000, 0, 1000)).toBe(250);
    expect(smithCost(10, 399, 400)).toBe(1);
    expect(smithCost(150, 350, 450)).toBe(9);
  });

  it('counts tool uses; the last one breaks the tool', () => {
    const id = 'journeymans-armorers-hammer';
    const fresh = item(id);
    expect(toolUses(catalog.get(id), fresh)).toEqual({ left: 20, max: 20 });
    expect(spendToolUse(fresh, 20)).toEqual({
      left: 19,
      update: [{ id: fresh.id, change: { usesSpent: 1 } }],
      remove: [],
    });
    const last = item(id, { usesSpent: 19 });
    expect(spendToolUse(last, 20)).toEqual({ left: 0, update: [], remove: [last.id] });
    const stack = item(id, { usesSpent: 19, quantity: 3 });
    expect(spendToolUse(stack, 20)).toEqual({
      left: 0,
      update: [{ id: stack.id, change: { quantity: 2, usesSpent: 0 } }],
      remove: [],
    });
  });
});
