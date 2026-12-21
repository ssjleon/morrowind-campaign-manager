import armorJson from '../../../public/data/armor.json';
import classesJson from '../../../public/data/classes.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ClassesData, InventoryItem, ItemsData, WeaponsData } from '../models';
import { armorClass } from './armor-class';
import { buildCatalog, indexCatalog } from './catalog';
import { withCustomEntries } from './custom-items';
import { carryingCapacity, encumbranceTier } from './encumbrance';
import {
  canEquip,
  carriedWeight,
  equipProblem,
  handsInUse,
  heldShield,
  usableProblem,
  wornPieces,
} from './equipment';
import { proficiencies } from './proficiencies';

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
  charge: null,
  soul: null,
  customName: null,
  customEnchantment: null,
  brew: null,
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
    expect(wornPieces(items, catalog)).toMatchObject([
      { slot: 'cuirass', type: 'Heavy', armorPoints: 9, name: 'Iron Cuirass' },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3, name: 'Iron Pauldron' },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3, name: 'Iron Pauldron' },
    ]);
  });

  it('counts a pair of gauntlets in one item as two pieces (Fists of Randagulf, 9 each)', () => {
    expect(wornPieces([inv('fists-of-randagulf-pair')], catalog)).toMatchObject([
      { slot: 'gauntlet', type: 'Heavy', armorPoints: 9 },
      { slot: 'gauntlet', type: 'Heavy', armorPoints: 9 },
    ]);
  });

  it("gives enchanted armor its base piece's armor points (Chest of Fire on a chitin cuirass: 6)", () => {
    expect(catalog.get('chitin:cuirass')?.armor?.armorPoints).toBe(6);
    expect(wornPieces([inv('chest-of-fire')], catalog)).toMatchObject([
      { slot: 'cuirass', type: 'Light', armorPoints: 6 },
    ]);
  });

  it("gives every enchanted piece with a base item the base piece's armor points", () => {
    const differ = [...catalog.values()].filter((e) => {
      if (e.category !== 'armor' || !e.baseName || e.rarity === 'common') return false;
      const base = [...catalog.values()].find(
        (b) => b.rarity === 'common' && b.name === e.baseName,
      );
      return base?.armor && base.armor.armorPoints !== e.armor?.armorPoints;
    });
    expect(differ.map((e) => e.id)).toEqual([]);
  });

  it("gives an artifact without a base item its own armor points (Lord's Mail: 30)", () => {
    expect(wornPieces([inv('lords-mail')], catalog)).toMatchObject([
      { slot: 'cuirass', type: 'Heavy', armorPoints: 30 },
    ]);
  });

  it("gives a custom-enchanted piece its base piece's armor points", () => {
    const made = {
      ...inv('iron:cuirass'),
      id: 'doc-1',
      customName: 'Warded Cuirass',
      customEnchantment: {
        kind: 'constant' as const,
        spells: [{ spellId: 'shield', magnitude: null, duration: null }],
        fullCharge: 400,
        costPerUse: 10,
        saveDC: 12,
        spellAttack: 4,
      },
    };
    const withMade = withCustomEntries(catalog, [made], new Map());
    expect(wornPieces([made], withMade)).toMatchObject([
      { slot: 'cuirass', type: 'Heavy', armorPoints: 9, name: 'Warded Cuirass' },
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

describe('class proficiencies (Basic Rules: only armor and weapons of your class)', () => {
  const classes = (classesJson as unknown as ClassesData).classes;
  const profsOf = (classId: string, subclassId: string | null = null, level = 1) => {
    const cls = classes.find((c) => c.id === classId)!;
    return proficiencies({
      cls,
      subclass: cls.subclasses.find((s) => s.id === subclassId) ?? null,
      level,
      chosenSkills: [],
      expertiseSkills: [],
      modifiers: [],
    });
  };
  const entry = (id: string) => catalog.get(id)!;

  it('keeps a Mage out of armor and away from axes, but not clothing or daggers', () => {
    const mage = profsOf('mage');
    expect(usableProblem(entry('iron:cuirass'), mage)).toBe("Your class can't wear Heavy armor");
    expect(usableProblem(entry('iron-war-axe'), mage)).toBe("Your class can't use Axe weapons");
    expect(usableProblem(entry('iron-dagger'), mage)).toBeNull();
    expect(usableProblem(entry('common-robe'), mage)).toBeNull();
  });

  it('lets a Monk use one-handed blunt weapons only', () => {
    const monk = profsOf('monk');
    expect(usableProblem(entry('iron-club'), monk)).toBeNull();
    expect(usableProblem(entry('iron-warhammer'), monk)).toBe(
      'Your class can only use one-handed Blunt Weapon weapons',
    );
  });

  it('needs Block and the shield type: a Bard holds light and medium shields, not heavy', () => {
    const bard = profsOf('bard');
    expect(usableProblem(entry('netch-leather-shield'), bard)).toBeNull();
    expect(usableProblem(entry('bonemold-shield'), bard)).toBeNull();
    expect(usableProblem(entry('iron-shield'), bard)).toBe("Your class can't use Heavy shields");
    expect(usableProblem(entry('netch-leather-shield'), profsOf('thief'))).toBe(
      "You aren't trained in Block, so you can't use shields",
    );
  });

  it('opens Heavy armor to a Battlemage from level 3', () => {
    expect(usableProblem(entry('iron:cuirass'), profsOf('mage', 'battlemage', 2))).not.toBeNull();
    expect(usableProblem(entry('iron:cuirass'), profsOf('mage', 'battlemage', 3))).toBeNull();
  });

  it('refuses to equip it, but it can stay in the inventory', () => {
    expect(equipProblem([], inv('iron:cuirass', false), catalog, profsOf('mage'))).toBe(
      "Your class can't wear Heavy armor",
    );
  });

  it('ignores equipped gear the class cannot use (no armor points, no shield)', () => {
    const items = [inv('iron:cuirass'), inv('iron-shield')];
    expect(wornPieces(items, catalog, profsOf('mage'))).toEqual([]);
    expect(heldShield(items, catalog, profsOf('mage'))).toBeNull();
    expect(wornPieces(items, catalog, profsOf('warrior')).length).toBe(1);
  });
});
