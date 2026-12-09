import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, InventoryItem, ItemsData, WeaponsData } from '../models';
import { armorClass } from './armor-class';
import { buildCatalog, indexCatalog } from './catalog';
import { carryingCapacity, encumbranceTier } from './encumbrance';
import {
  canEquip,
  carriedWeight,
  equipProblem,
  handsInUse,
  heldShield,
  wornPieces,
} from './equipment';

const weapons = weaponsJson as WeaponsData;
const catalog = indexCatalog(
  buildCatalog(weapons, armorJson as ArmorData, itemsJson as unknown as ItemsData),
);

/** An inventory item of `catalogId` (worn unless `equipped` is false). */
const inv = (catalogId: string, equipped = true, quantity = 1): InventoryItem => ({
  catalogId,
  quantity,
  equipped,
  acquiredBy: 'added',
  pricePaid: null,
  usesSpent: 0,
  soul: null,
  addedAt: null,
});
const piece = (slot: string, equipped = true) => inv(`iron:${slot}`, equipped);
const sword = (equipped = true) => inv('iron-longsword', equipped);
const claymore = (equipped = false) =>
  inv(weapons.weapons.find((w) => w.type === 'Claymore')!.id, equipped);
const shield = (equipped = true) => inv('netch-leather-shield', equipped);

describe('wornPieces / heldShield', () => {
  it('lists the equipped armor pieces, one entry per pauldron', () => {
    const items = [piece('cuirass'), piece('pauldron'), piece('pauldron'), piece('helm', false)];
    expect(wornPieces(items, catalog)).toEqual([
      { slot: 'cuirass', type: 'Heavy', armorPoints: 9 },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3 },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3 },
    ]);
  });

  it('counts a pair of gauntlets in one item as two pieces (Fists of Randagulf, 9 each)', () => {
    expect(wornPieces([inv('fists-of-randagulf-pair')], catalog)).toEqual([
      { slot: 'gauntlet', type: 'Heavy', armorPoints: 9 },
      { slot: 'gauntlet', type: 'Heavy', armorPoints: 9 },
    ]);
  });

  it('gives enchanted armor its own armor points (Chest of Fire on a chitin cuirass: 6)', () => {
    expect(wornPieces([inv('chest-of-fire')], catalog)).toEqual([
      { slot: 'cuirass', type: 'Light', armorPoints: 6 },
    ]);
  });

  it('finds the shield held', () => {
    expect(heldShield([shield(false)], catalog)).toBeNull();
    expect(heldShield([shield()], catalog)?.shield?.ac).toBe(1);
  });

  it('feeds armorClass: an iron cuirass and pauldrons on End 1 is 10 + 1 + 1 armor', () => {
    const items = [piece('cuirass'), piece('pauldron'), piece('pauldron'), shield()];
    const mods = {
      strength: 0,
      intelligence: 0,
      willpower: 0,
      agility: 0,
      speed: 0,
      endurance: 1,
      personality: 0,
      luck: 0,
    };
    expect(
      armorClass({ pieces: wornPieces(items, catalog), attributeMods: mods, shieldAc: 1 }),
    ).toBe(13);
  });
});

describe('equipProblem', () => {
  it('allows two pauldrons but not a third', () => {
    expect(equipProblem([piece('pauldron')], piece('pauldron', false), catalog)).toBeNull();
    expect(
      equipProblem([piece('pauldron'), piece('pauldron')], piece('pauldron', false), catalog),
    ).toBe('You already wear two pauldrons');
  });

  it('allows one cuirass, one helm, one pair of greaves', () => {
    expect(equipProblem([piece('cuirass')], piece('cuirass', false), catalog)).toBe(
      'You already wear a cuirass',
    );
    expect(equipProblem([piece('greaves')], piece('greaves', false), catalog)).toBe(
      'You already wear greaves',
    );
  });

  it('needs both gauntlet places for a pair in one item', () => {
    expect(equipProblem([], inv('fists-of-randagulf-pair', false), catalog)).toBeNull();
    expect(equipProblem([piece('gauntlet')], inv('fists-of-randagulf-pair', false), catalog)).toBe(
      'Needs both gauntlet places free',
    );
  });

  it('shares two hands between weapons and a shield', () => {
    expect(handsInUse([sword(), shield()], catalog)).toBe(2);
    expect(equipProblem([sword(), shield()], sword(false), catalog)).toBe('Your hands are full');
    expect(equipProblem([sword(false)], claymore(), catalog)).toBeNull();
    expect(equipProblem([shield()], claymore(), catalog)).toBe('Needs both hands free');
    expect(equipProblem([shield()], shield(false), catalog)).toBe('You already hold a shield');
  });

  it('holds an enchanted weapon with its base weapon (Firebite Club: one hand)', () => {
    expect(handsInUse([inv('firebite-club')], catalog)).toBe(1);
  });

  it("refuses what can't be worn or held (potions, arrows)", () => {
    expect(canEquip(catalog.get('bargain-restore-health'))).toBe(false);
    expect(canEquip(catalog.get('steel-arrow'))).toBe(false);
    expect(equipProblem([], inv('bargain-restore-health', false), catalog)).toBe(
      "This can't be worn or held",
    );
  });

  describe('clothing and jewelry', () => {
    it('one amulet, two rings, one belt, robe, shirt', () => {
      expect(equipProblem([inv('common-amulet')], inv('expensive-amulet', false), catalog)).toBe(
        'You already wear an amulet',
      );
      expect(equipProblem([inv('common-ring')], inv('expensive-ring', false), catalog)).toBeNull();
      expect(
        equipProblem(
          [inv('common-ring'), inv('common-ring')],
          inv('expensive-ring', false),
          catalog,
        ),
      ).toBe('You already wear two rings');
      expect(equipProblem([inv('common-belt')], inv('expensive-belt', false), catalog)).toBe(
        'You already wear a belt',
      );
      expect(equipProblem([inv('common-robe')], inv('expensive-robe', false), catalog)).toBe(
        'You already wear a robe',
      );
      expect(equipProblem([inv('common-shirt')], inv('expensive-shirt', false), catalog)).toBe(
        'You already wear a shirt',
      );
    });

    it('pants or a skirt, not both', () => {
      expect(equipProblem([inv('common-pants')], inv('common-skirt', false), catalog)).toBe(
        'You already wear pants or a skirt',
      );
    });

    it('a shirt, pants and a robe together are fine', () => {
      expect(
        equipProblem(
          [inv('common-shirt'), inv('common-pants')],
          inv('common-robe', false),
          catalog,
        ),
      ).toBeNull();
    });

    it('no gloves under gauntlets, and no gauntlets over gloves', () => {
      expect(equipProblem([piece('gauntlet')], inv('common-gloves', false), catalog)).toBe(
        "Gloves can't be worn under gauntlets",
      );
      expect(equipProblem([inv('common-gloves')], piece('gauntlet', false), catalog)).toBe(
        "Gauntlets don't go over gloves: take the gloves off first",
      );
    });

    it('no shoes under boots, and no boots over shoes', () => {
      expect(equipProblem([piece('boots')], inv('common-shoes', false), catalog)).toBe(
        "Shoes can't be worn under boots",
      );
      expect(equipProblem([inv('common-shoes')], piece('boots', false), catalog)).toBe(
        "Boots don't go over shoes: take the shoes off first",
      );
    });

    it('pants can be worn under greaves', () => {
      expect(equipProblem([piece('greaves')], inv('common-pants', false), catalog)).toBeNull();
      expect(equipProblem([inv('common-pants')], piece('greaves', false), catalog)).toBeNull();
    });
  });
});

describe('carriedWeight', () => {
  it('adds up everything carried, equipped or not, times the quantity', () => {
    const items = [
      inv('iron-longsword', false, 2),
      piece('cuirass', false),
      inv('corkbulb-arrow', false, 15),
    ];
    expect(carriedWeight(items, catalog)).toBe(20 * 2 + 30 + 1.5);
  });

  it('counts items without a weight as 0, and enchanted items at their base weight', () => {
    expect(carriedWeight([inv('bargain-restore-health', false, 3)], catalog)).toBe(0);
    expect(carriedWeight([inv('firebite-club', false)], catalog)).toBe(6);
  });

  it('feeds encumbranceTier (Strength 10 carries 250)', () => {
    const items = [inv('iron-longsword', false, 4)];
    expect(encumbranceTier(carriedWeight(items, catalog), carryingCapacity(10))).toBe('Burdened');
  });
});
