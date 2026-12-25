import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { CustomCategory, CustomItem, CustomItemOf, ItemsData, WeaponsData } from '../models';
import { deriveSheet } from '../pages/character-sheet/logic/derive';
import { damageItem } from '../pages/character-sheet/logic/durability-actions';
import { inventoryRows } from '../pages/character-sheet/logic/items';
import { sell, sellProblem } from '../pages/character-sheet/logic/armory-actions';
import {
  fullCatalog,
  item,
  sheetData,
  stateOf,
  testWarrior,
} from '../pages/character-sheet/logic/testing';
import { potionTable } from './alchemy';
import { CatalogEntry } from './catalog';
import {
  armoryEnchantmentFits,
  blankCustomItem,
  cleanCustomItem,
  CUSTOM_CATEGORIES,
  customEnchantmentKinds,
  customFields,
  customItemEntry,
  customItemProblems,
  fromCatalogEntry,
  isQuestItem,
  tableEffect,
  withCustomEntries,
  withPotionQuality,
  withWeaponMaterial,
  withWeaponType,
} from './custom-items';
import { customKey } from './enchanting';
import { sumParts } from './roll-parts';
import { listPrice } from './selling';

const weapons = weaponsJson as WeaponsData;
const spellsById = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
const ctx = { catalog: fullCatalog, spellsById };
const entryNamed = (name: string) => [...fullCatalog.values()].find((e) => e.name === name)!;
const inInventory = (custom: CustomItem, more = {}) => item('custom-item', { custom, ...more });

/** The stats an item works with: everything but its id, texts, rarity and filter-only fields. */
function works(e: CatalogEntry) {
  const {
    id: _id,
    rarity: _r,
    baseName: _b,
    description: _d,
    note: _n,
    keyStat: _k,
    material: _m,
    enchantCapacity: _c,
    where,
    slot,
    weapon,
    ...rest
  } = e;
  return {
    ...rest,
    // A copy of the Potion of Heroism keeps its text only: its effects are done by hand.
    potion: e.potion && { ...e.potion, fatigueRegen: undefined },
    // Potions: an Armory filter only ("Restore").
    slot: e.potion ? null : slot,
    // Only an ingredient's place matters to a player.
    where: e.category === 'ingredient' ? where : null,
    silverGrade: weapon?.silverGrade ?? rest.silverGrade ?? false,
    weapon: weapon && {
      type: weapon.type,
      skill: weapon.skill,
      damageDie: weapon.damageDie,
      versatileDie: weapon.versatileDie,
      materialBonus: weapon.materialBonus,
      hands: weapon.hands,
      properties: weapon.properties.map((p) => p.replace(/ \(.*$/, '')),
      silverGrade: weapon.silverGrade,
      range: weapon.range,
      damageAttribute: weapon.damageAttribute,
    },
  };
}

describe('Start from an Armory item', () => {
  it('copies every Armory item (but Blank Parchment) with the same stats and no problems', () => {
    const wrong: string[] = [];
    for (const e of fullCatalog.values()) {
      const custom = fromCatalogEntry(e, spellsById);
      if (!custom) {
        expect(e.name).toBe('Blank Parchment');
        continue;
      }
      const problems = customItemProblems(custom, ctx);
      if (problems.length) wrong.push(`${e.name}: ${problems.join('; ')}`);
      const clean = cleanCustomItem(custom, ctx);
      const copy = works(customItemEntry(clean, 'x', ctx)) as Record<string, unknown>;
      for (const [key, value] of Object.entries(works(e))) {
        const [a, b] = [copy[key], value].map((v) => JSON.stringify(sorted(v)));
        if (a !== b) wrong.push(`${e.name}, ${key}: ${a}, not ${b}`);
      }
    }
    expect(wrong.slice(0, 12)).toEqual([]);
  });

  it('leaves what the Armory item lacks as none, never a made-up value', () => {
    const copies = [...fullCatalog.values()].map((e) => ({
      e,
      c: fromCatalogEntry(e, spellsById),
    }));
    const noQuality = (cat: CustomCategory[]) =>
      copies.filter(
        ({ c }) =>
          c && cat.includes(c.category) && 'quality' in c.stats && c.stats.quality === null,
      );
    expect(noQuality(['potion', 'poison']).length).toBe(23);
    expect(noQuality(['clothing']).length).toBe(87);
    for (const { e } of noQuality(['potion', 'poison', 'clothing'])) expect(e.quality).toBeNull();

    const star = fromCatalogEntry(
      entryNamed('Azura’s Star') ?? entryNamed("Azura's Star"),
      spellsById,
    )!;
    expect(star.stats).toEqual({ tool: 'soul gem', holdsUpTo: null, reusable: true });
    const right = copies.filter(
      ({ c }) => c?.category === 'armor' && c.stats.slot === 'gauntlet-right',
    );
    expect(right).toHaveLength(1);
    expect(customItemProblems(right[0].c!, ctx)).toEqual([]);
  });
});

function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, sorted(x)]),
    );
  return v;
}

describe('potion effects from the tables', () => {
  const table = potionTable(itemsJson as unknown as ItemsData);

  it('untouched effects follow a new quality, edited ones stay, none invents nothing', () => {
    const health = tableEffect('Restore Health', 'Bargain', table);
    const edited = { ...tableEffect('Fortify Health', 'Bargain', table), strength: '99' };
    const potion = {
      ...blankCustomItem('potion'),
      stats: { quality: 'Bargain', effects: [health, edited] },
    } as CustomItemOf<'potion'>;
    const better = withPotionQuality(potion, 'Quality', table) as CustomItemOf<'potion'>;
    expect(better.stats.effects[0]).toEqual(tableEffect('Restore Health', 'Quality', table));
    expect(better.stats.effects[0].strength).not.toBe(health.strength);
    expect(better.stats.effects[1].strength).toBe('99');
    expect(tableEffect('Restore Health', null, table)).toMatchObject({
      strength: null,
      durationRounds: null,
    });
  });
});

describe('the form', () => {
  it('asks for every specification of each category', () => {
    const fields = Object.fromEntries(
      CUSTOM_CATEGORIES.map((c) => [c, customFields(blankCustomItem(c))]),
    );
    expect(fields).toEqual({
      other: ['questItem', 'text'],
      weapon: [
        'weaponType',
        'weaponSkill',
        'damageDie',
        'weaponMaterial',
        'materialBonus',
        'hands',
        'properties',
        'damageAttribute',
        'silverGrade',
        'durability',
        'enchantment',
      ],
      ammunition: ['ammoKind', 'damageBonus', 'weaponMaterial', 'silverGrade', 'enchantment'],
      armor: [
        'armorSlot',
        'armorType',
        'armorPoints',
        'material',
        'rating',
        'durability',
        'enchantment',
      ],
      shield: ['armorType', 'shieldAc', 'tower', 'material', 'rating', 'durability', 'enchantment'],
      clothing: ['clothingSlot', 'clothingQuality', 'enchantment'],
      potion: ['potionQuality', 'potionEffects'],
      poison: ['potionQuality', 'poisonDC', 'potionEffects'],
      ingredient: ['ingredientEffects', 'where'],
      scroll: ['spell', 'saveDC', 'spellAttack'],
      tool: ['tool', 'bonus', 'uses'],
    });
  });

  it('hides durability and shows a range once Thrown is chosen', () => {
    const blank = blankCustomItem('weapon') as CustomItemOf<'weapon'>;
    const star = withWeaponType(
      { ...blank, stats: { ...blank.stats, durability: 200 } },
      'Throwing Star',
      weapons,
    );
    expect(customFields(star)).toContain('range');
    expect(customFields(star)).not.toContain('durability');
    expect(star.stats).toMatchObject({ durability: null });
    expect(customEnchantmentKinds(star)).toEqual(['strikes']);
  });

  it('fills in a weapon type and material from the book', () => {
    let sword = withWeaponType(
      blankCustomItem('weapon') as CustomItemOf<'weapon'>,
      'Longsword',
      weapons,
    ) as CustomItemOf<'weapon'>;
    sword = withWeaponMaterial(sword, 'Silver', weapons) as CustomItemOf<'weapon'>;
    const book = weapons.weapons.find((w) => w.type === 'Longsword' && w.material === 'Silver')!;
    expect(sword.stats).toMatchObject({
      skill: book.skill,
      damageDie: book.damageDie,
      versatileDie: book.versatileDie,
      materialBonus: book.materialBonus,
      silverGrade: true,
    });
  });

  it('says what is missing', () => {
    expect(customItemProblems(blankCustomItem('other'), ctx)).toEqual(['Give the item a name']);
    expect(customItemProblems(blankCustomItem('armor'), ctx)).toContain(
      'Armor points: a whole number from 0',
    );
    expect(customItemProblems(blankCustomItem('scroll'), ctx)).toContain('Pick a spell');
  });

  it('only offers Armory enchantments of the same kind of item', () => {
    const ring = [...fullCatalog.values()].find((e) => e.clothingSlot === 'ring' && e.enchantment)!;
    expect(armoryEnchantmentFits(blankCustomItem('clothing'), ring)).toBe(true);
    expect(armoryEnchantmentFits(blankCustomItem('weapon'), ring)).toBe(false);
  });
});

// ------------------------------------------------------------------ on the sheet

const longsword: CustomItem = {
  name: 'Oathkeeper of Balmora',
  category: 'weapon',
  description: 'An old Hlaalu blade.',
  weight: 7,
  price: 300,
  enchantment: null,
  stats: {
    type: 'Longsword',
    skill: 'Long Blade',
    damageDie: '1d8',
    material: null,
    materialBonus: 3,
    versatileDie: null,
    hands: 1,
    properties: ['Keen'],
    range: null,
    damageAttribute: null,
    silverGrade: true,
    durability: 120,
  },
};
const cuirass: CustomItem = {
  name: 'Warden’s Plate',
  category: 'armor',
  description: '',
  weight: 30,
  price: null,
  enchantment: null,
  stats: {
    slot: 'cuirass',
    type: 'Heavy',
    armorPoints: 60,
    material: null,
    rating: 4,
    durability: 300,
  },
};

function sheet(items: ReturnType<typeof item>[], character = testWarrior()) {
  const catalog = withCustomEntries(fullCatalog, items, spellsById);
  return deriveSheet(character, stateOf(character), items, sheetData, catalog);
}

describe('custom items on the sheet', () => {
  it('a custom weapon attacks with its own die, bonus, properties and durability', () => {
    const doc = inInventory(longsword, { equipped: true, durability: 90 });
    const plain = sheet([item('iron-longsword', { equipped: true })]).attacks[0];
    const attack = sheet([doc]).attacks[0];
    expect(attack.weapon.name).toBe('Oathkeeper of Balmora');
    expect(attack.itemId).toBe(doc.id);
    // The same skill, attribute and Prof as an iron longsword; the damage bonus is its own.
    expect(attack.hitBonus).toBe(plain.hitBonus);
    expect(attack.damageText).toMatch(/^1d8/);
    expect(sumParts(attack.damage.parts) - sumParts(plain.damage.parts)).toBe(
      3 - plain.weapon.materialBonus,
    );
    expect(attack.weapon.materialBonus).toBe(3);
    expect(attack.critMin).toBe(19);
    expect(attack.durability).toMatchObject({ current: 90, full: 120 });
  });

  it('custom armor and shields count for AC, and weight for the load', () => {
    const bare = sheet([]);
    const worn = sheet([inInventory(cuirass, { equipped: true })]);
    expect(worn.ac.armorPoints).toBe(60);
    expect(worn.ac.armorBonus).toBe(6);
    expect(worn.ac.pieces[0]).toMatchObject({ name: 'Warden’s Plate', points: 60 });
    expect(worn.encumbrance.weight - bare.encumbrance.weight).toBe(30);
    // Broken: it no longer counts.
    const broken = sheet([inInventory(cuirass, { equipped: true, durability: 0 })]);
    expect(broken.ac.armorPoints).toBe(0);
  });

  it('proficiency applies: a character without heavy armor can’t use it', () => {
    const mage = { ...testWarrior(), classId: 'mage', fightingStyle: null };
    const view = sheet([inInventory(cuirass, { equipped: true })], mage as never);
    expect(view.ac.armorPoints).toBe(0);
  });

  it('identical copies stack, different ones don’t', () => {
    const wolf: CustomItem = {
      ...blankCustomItem('other', false),
      name: 'Wolf Pelt',
      price: 10,
    } as CustomItem;
    const items = [
      inInventory(wolf, { quantity: 2 }),
      inInventory({ ...wolf }),
      inInventory({ ...wolf, price: 20 } as CustomItem),
    ];
    const rows = inventoryRows(
      items,
      withCustomEntries(fullCatalog, items, spellsById),
      sheet([]).proficiencies,
    );
    expect(rows.map((r) => r.quantity).sort()).toEqual([1, 3]);
    expect(rows.every((r) => r.custom)).toBe(true);
  });

  it('a custom weapon can carry a spell enchantment', () => {
    const spell =
      sheetData.spells.spells.find((s) => s.name === 'Firebite') ?? sheetData.spells.spells[0];
    const e = customItemEntry(
      {
        ...longsword,
        enchantment: {
          from: 'spells',
          kind: 'strikes',
          spells: [
            {
              spellId: spell.id,
              magnitude: spell.magnitude && 'dice' in spell.magnitude ? spell.magnitude.dice : null,
              duration: null,
            },
          ],
          fullCharge: 100,
          costPerUse: 10,
          saveDC: 13,
          spellAttack: 5,
        },
      } as CustomItem,
      'x',
      ctx,
    );
    expect(e.enchantment).toMatchObject({ kind: 'strikes', charge: 100, costPerUse: 10 });
    expect(e.category).toBe('weapon');
    expect(e.enchantCapacity).toBeNull();
  });
});

describe('Quest & other items', () => {
  const quest = (questItem: boolean): CustomItem => ({
    ...(blankCustomItem('other', questItem) as CustomItemOf<'other'>),
    name: 'Wolf Pelt',
    price: 10,
  });
  const entryFor = (doc: ReturnType<typeof item>) =>
    withCustomEntries(fullCatalog, [doc], spellsById).get(customKey(doc.id))!;

  it('ticked: can’t be sold or damaged, and is asked about before dropping', () => {
    const doc = inInventory(quest(true));
    expect(isQuestItem(doc)).toBe(true);
    expect(sellProblem(entryFor(doc), [doc], 10)).toContain('quest item');
    expect(
      damageItem({
        entry: entryFor(doc),
        item: doc,
        amount: 5,
        source: null,
        repair: { neverFails: null, freeOnShortRest: null, bonusAction: null, armorFloor: null },
        poisons: {},
        characterName: 'Manami',
      }),
    ).toHaveProperty('problem');
  });

  it('not ticked: sells like any ordinary item, for half its value', () => {
    const doc = inInventory(quest(false), { quantity: 3 });
    expect(isQuestItem(doc)).toBe(false);
    const result = sell({
      entry: entryFor(doc),
      docs: [doc],
      price: listPrice(entryFor(doc), doc, fullCatalog),
      count: 3,
      gold: 5,
      characterName: 'Manami',
      bonus: null,
    });
    expect(result).toMatchObject({ commit: { gold: 20 } });
  });

  it('the tick is on by default', () => {
    expect((blankCustomItem('other') as CustomItemOf<'other'>).stats.questItem).toBe(true);
  });
});
