import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import { CatalogEntry } from './catalog';
import {
  canRecharge,
  chargeAfterLongRest,
  chargeAfterRecharge,
  chargeChange,
  chargeOf,
  currentCharge,
  itemUses,
  longRestRegain,
  maxUses,
  soulProblem,
  usesFromCharge,
  usesLeft,
  usesSpentAfterLongRest,
} from './enchantment';

const catalog = indexCatalog(
  buildCatalog(
    weaponsJson as WeaponsData,
    armorJson as ArmorData,
    itemsJson as unknown as ItemsData,
  ),
);
const get = (id: string) => catalog.get(id)!;
const plain = { charge: null, usesSpent: 0 };

/** An artifact with uses but no charge ("3 per day"): a counter. */
const counted: CatalogEntry = {
  ...get('firebite-club'),
  enchantment: { ...get('firebite-club').enchantment!, charge: null, costPerUse: null, uses: 3 },
};

describe('charge and uses', () => {
  it('reads full charge and cost per use (Firebite Club 10/1, Chest of Fire 10/2, Scourge 300/60)', () => {
    expect(chargeOf(get('firebite-club'))).toEqual({ full: 10, cost: 1 });
    expect(chargeOf(get('chest-of-fire'))).toEqual({ full: 10, cost: 2 });
    expect(chargeOf(get('scourge'))).toEqual({ full: 300, cost: 60 });
    expect(chargeOf(get('iron-longsword'))).toBeNull();
    expect(chargeOf(counted)).toBeNull();
  });

  it('full uses = floor(full charge ÷ cost)', () => {
    expect(maxUses(get('firebite-club'))).toBe(10);
    expect(maxUses(get('chest-of-fire'))).toBe(5);
    expect(maxUses(get('steel-jinkblade-of-the-aegis'))).toBe(10);
    expect(maxUses(get('iron-longsword'))).toBeNull();
    expect(maxUses(undefined)).toBeNull();
  });

  it('uses left = floor(charge ÷ cost): 280 charge at 40 is 7 uses', () => {
    expect(usesFromCharge(280, 40)).toBe(7);
    expect(usesFromCharge(39, 40)).toBe(0);
  });

  it('shows "Charge 280/400 · 7 of 10 uses" for a charged item', () => {
    const blade = get('steel-jinkblade-of-the-aegis'); // 440 / 44
    expect(itemUses(blade, { charge: 300, usesSpent: 0 })).toEqual({
      kind: 'charge',
      charge: 300,
      full: 440,
      cost: 44,
      left: 6,
      max: 10,
    });
    expect(itemUses(blade, plain)).toMatchObject({ charge: 440, left: 10 });
  });

  it('keeps a plain counter for items with directly given uses', () => {
    expect(itemUses(counted, { charge: null, usesSpent: 1 })).toEqual({
      kind: 'counter',
      left: 2,
      max: 3,
    });
    expect(usesLeft(5, 7)).toBe(0);
  });

  it('converts an older uses-spent count into charge', () => {
    expect(currentCharge({ charge: null, usesSpent: 3 }, 10, 2)).toBe(4);
    expect(currentCharge({ charge: null, usesSpent: 9 }, 10, 2)).toBe(0);
    expect(currentCharge({ charge: 7, usesSpent: 3 }, 10, 2)).toBe(7);
  });

  it('stores null when full, and always clears the old uses count', () => {
    expect(chargeChange(10, 10)).toEqual({ charge: null, usesSpent: 0 });
    expect(chargeChange(4, 10)).toEqual({ charge: 4, usesSpent: 0 });
  });
});

describe('long rest', () => {
  it('gives back 1 use, or 2 when proficient in Enchant', () => {
    expect(longRestRegain(false)).toBe(1);
    expect(longRestRegain(true)).toBe(2);
    expect(chargeAfterLongRest(80, 400, 40, false)).toBe(120);
    expect(chargeAfterLongRest(80, 400, 40, true)).toBe(160);
    expect(usesSpentAfterLongRest(4, false)).toBe(3);
    expect(usesSpentAfterLongRest(4, true)).toBe(2);
  });

  it('never above full', () => {
    expect(chargeAfterLongRest(390, 400, 40, true)).toBe(400);
    expect(usesSpentAfterLongRest(1, true)).toBe(0);
  });
});

describe('recharging with a soul gem', () => {
  it('needs an enchantment measured in charge', () => {
    expect(canRecharge(get('firebite-club'))).toBe(true);
    expect(canRecharge(get('scourge'))).toBe(true);
    expect(canRecharge(get('iron-longsword'))).toBe(false);
    expect(canRecharge(counted)).toBe(false);
  });

  it('adds the soul as charge: 400 full, 40 per use, 80 left, soul 200 -> 280, 7 uses', () => {
    const charge = chargeAfterRecharge(80, 400, 200);
    expect(charge).toBe(280);
    expect(usesFromCharge(charge, 40)).toBe(7);
  });

  it('never above full charge (a 600 soul is not 600 uses)', () => {
    expect(chargeAfterRecharge(80, 400, 600)).toBe(400);
    expect(usesFromCharge(chargeAfterRecharge(0, 10, 600), 1)).toBe(10);
  });
});

describe('soulProblem', () => {
  it('accepts a soul up to the gem size (Petty: 30)', () => {
    expect(soulProblem(get('petty-soul-gem'), 30)).toBeNull();
    expect(soulProblem(get('petty-soul-gem'), 31)).toBe('Petty Soul Gem holds souls up to 30');
  });

  it("takes souls up to 600 in Azura's Star", () => {
    expect(soulProblem(get('azuras-star'), 600)).toBeNull();
  });

  it('refuses 0, fractions and anything that is not a soul gem', () => {
    expect(soulProblem(get('petty-soul-gem'), 0)).toMatch(/whole number/);
    expect(soulProblem(get('petty-soul-gem'), 2.5)).toMatch(/whole number/);
    expect(soulProblem(get('iron-longsword'), 10)).toBe('Only a soul gem holds a soul');
  });
});
