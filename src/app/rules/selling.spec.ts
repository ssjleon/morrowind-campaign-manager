import { fullCatalog, item } from '../pages/character-sheet/logic/testing';
import { listPrice, POTION_PRICES, sellShare, sellTotal } from './selling';

const get = (id: string) => fullCatalog.get(id)!;
const TRADER = { percent: 10, label: "Trader's Eye" };

describe('selling', () => {
  it('half the list price, rounded down on the total', () => {
    const potion = get('bargain-restore-health'); // 5 gold
    expect(sellShare(potion)).toBe(2);
    expect(sellTotal(potion, 5, 1)).toBe(2);
    expect(sellTotal(potion, 5, 3)).toBe(7); // 7.5
  });

  it('a quarter for poisons', () => {
    const poison = get('standard-poison'); // 35 gold
    expect(sellShare(poison)).toBe(4);
    expect(sellTotal(poison, 35, 1)).toBe(8); // 8.75
  });

  it("Trader's Eye adds 10% before rounding", () => {
    expect(sellTotal(get('iron-longsword'), 100, 1, TRADER)).toBe(55);
    expect(sellTotal(get('bargain-restore-health'), 5, 4, TRADER)).toBe(11);
  });

  it('the potion prices are the bought potions of each quality', () => {
    for (const [quality, price] of Object.entries(POTION_PRICES)) {
      expect(get(`${quality.toLowerCase()}-restore-health`).price, quality).toBe(price);
    }
  });

  it('a brew sells by its quality, a made item as its base item', () => {
    const brew = item('brewed-potion', {
      customName: 'My brew',
      brew: { quality: 'Quality', poison: false, effects: [] },
    });
    expect(listPrice(get('bargain-restore-health'), brew, fullCatalog)).toBe(80);
    const made = item('iron-longsword', {
      customName: 'Ember',
      customEnchantment: {
        kind: 'strikes',
        spells: [],
        fullCharge: 400,
        costPerUse: 40,
        saveDC: 12,
        spellAttack: 4,
      },
    });
    expect(listPrice(get('iron-longsword'), made, fullCatalog)).toBe(get('iron-longsword').price);
  });
});
