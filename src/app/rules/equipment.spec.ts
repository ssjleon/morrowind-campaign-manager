import armorJson from '../../../public/data/armor.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ArmorSlot, InventoryItem, WeaponsData } from '../models';
import { armorClass } from './armor-class';
import { encumbranceTier, carryingCapacity } from './encumbrance';
import {
  carriedWeight,
  EquipmentData,
  equipProblem,
  handsInUse,
  heldShield,
  wornPieces,
} from './equipment';

const armor = armorJson as ArmorData;
const weapons = weaponsJson as WeaponsData;
const data: EquipmentData = {
  weapons: weapons.weapons,
  ammunition: weapons.ammunition,
  armorSets: armor.armorSets,
  shields: armor.shields,
};

const piece = (slot: ArmorSlot, equipped = true): InventoryItem => ({
  kind: 'armor',
  armorSetId: 'iron',
  slot,
  equipped,
});
const sword = (equipped = true): InventoryItem => ({
  kind: 'weapon',
  weaponId: 'iron-longsword',
  quantity: 1,
  equipped,
});
const claymore = (equipped = false): InventoryItem => ({
  kind: 'weapon',
  weaponId: weapons.weapons.find((w) => w.type === 'Claymore')!.id,
  quantity: 1,
  equipped,
});
const shield = (equipped = true): InventoryItem => ({
  kind: 'shield',
  shieldId: 'netch-leather-shield',
  equipped,
});

describe('wornPieces / heldShield', () => {
  it('lists the equipped armor pieces, one entry per pauldron', () => {
    const items = [piece('cuirass'), piece('pauldron'), piece('pauldron'), piece('helm', false)];
    expect(wornPieces(items, data)).toEqual([
      { slot: 'cuirass', type: 'Heavy', armorPoints: 9 },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3 },
      { slot: 'pauldron', type: 'Heavy', armorPoints: 3 },
    ]);
  });

  it('finds the shield held', () => {
    expect(heldShield([shield(false)], data)).toBeNull();
    expect(heldShield([shield()], data)?.ac).toBe(1);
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
    expect(armorClass({ pieces: wornPieces(items, data), attributeMods: mods, shieldAc: 1 })).toBe(
      13,
    );
  });
});

describe('equipProblem', () => {
  it('allows two pauldrons but not a third', () => {
    expect(equipProblem([piece('pauldron')], piece('pauldron', false), data)).toBeNull();
    expect(
      equipProblem([piece('pauldron'), piece('pauldron')], piece('pauldron', false), data),
    ).toBe('You already wear two pauldrons');
  });

  it('allows one cuirass', () => {
    expect(equipProblem([piece('cuirass')], piece('cuirass', false), data)).toBe(
      'You already wear a cuirass',
    );
  });

  it('shares two hands between weapons and a shield', () => {
    expect(handsInUse([sword(), shield()], data)).toBe(2);
    expect(equipProblem([sword(), shield()], sword(false), data)).toBe('Your hands are full');
    expect(equipProblem([sword(false)], claymore(), data)).toBeNull();
    expect(equipProblem([shield()], claymore(), data)).toBe('Needs both hands free');
    expect(equipProblem([shield()], shield(false), data)).toBe('You already hold a shield');
  });
});

describe('carriedWeight', () => {
  it('adds up everything carried, equipped or not, times the quantity', () => {
    const items: InventoryItem[] = [
      { ...sword(false), quantity: 2 } as InventoryItem,
      piece('cuirass', false),
      { kind: 'misc', name: 'Rope', weight: 5, quantity: 1 },
      { kind: 'ammunition', ammunitionId: 'corkbulb-arrow', quantity: 15 },
    ];
    expect(carriedWeight(items, data)).toBe(20 * 2 + 30 + 5 + 1.5);
  });

  it('feeds encumbranceTier (Strength 10 carries 250)', () => {
    const items: InventoryItem[] = [{ kind: 'misc', name: 'Crate', weight: 70, quantity: 1 }];
    expect(encumbranceTier(carriedWeight(items, data), carryingCapacity(10))).toBe('Burdened');
  });
});
