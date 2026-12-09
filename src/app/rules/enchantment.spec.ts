import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import {
  canRecharge,
  longRestRegain,
  maxUses,
  rechargeRegain,
  soulProblem,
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

describe('maxUses / usesLeft', () => {
  it('counts Strikes and Used enchantments (Firebite Club 10, Chest of Fire 5)', () => {
    expect(maxUses(get('firebite-club'))).toBe(10);
    expect(maxUses(get('chest-of-fire'))).toBe(5);
  });

  it("doesn't count plain items", () => {
    expect(maxUses(get('iron-longsword'))).toBeNull();
    expect(maxUses(undefined)).toBeNull();
  });

  it('never goes below 0 uses left', () => {
    expect(usesLeft(5, 2)).toBe(3);
    expect(usesLeft(5, 7)).toBe(0);
  });
});

describe('long rest', () => {
  it('gives back 1 use, or 2 when proficient in Enchant', () => {
    expect(longRestRegain(false)).toBe(1);
    expect(longRestRegain(true)).toBe(2);
    expect(usesSpentAfterLongRest(4, false)).toBe(3);
    expect(usesSpentAfterLongRest(4, true)).toBe(2);
  });

  it('never above full uses', () => {
    expect(usesSpentAfterLongRest(1, true)).toBe(0);
    expect(usesSpentAfterLongRest(0, false)).toBe(0);
  });
});

describe('recharging with a soul gem', () => {
  it('needs counted uses and a cost per use', () => {
    expect(canRecharge(get('firebite-club'))).toBe(true);
    expect(canRecharge(get('scourge'))).toBe(true);
    expect(canRecharge(get('iron-longsword'))).toBe(false);
  });

  it('regains floor(soul ÷ cost) uses (Chest of Fire costs 2: a soul of 5 gives 2)', () => {
    expect(rechargeRegain(get('chest-of-fire'), 5, 5)).toBe(2);
  });

  it('never gives back more than was spent', () => {
    expect(rechargeRegain(get('firebite-club'), 3, 30)).toBe(3);
  });

  it('gives nothing when the soul is too small for one use (Scourge costs 60)', () => {
    expect(rechargeRegain(get('scourge'), 2, 59)).toBe(0);
    expect(rechargeRegain(get('scourge'), 2, 120)).toBe(2);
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
