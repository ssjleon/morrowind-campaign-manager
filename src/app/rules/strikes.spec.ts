import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, InventoryItem, ItemsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import { ammoKind, isAmmo } from './ammunition';
import { spendStrike, strikeOf } from './strikes';

const weapons = weaponsJson as WeaponsData;
const catalog = indexCatalog(
  buildCatalog(weapons, armorJson as ArmorData, itemsJson as unknown as ItemsData),
);
const get = (id: string) => catalog.get(id)!;
const doc = (catalogId: string, over: Partial<InventoryItem> = {}) => ({
  id: `${catalogId}-doc`,
  catalogId,
  quantity: 1,
  equipped: true,
  acquiredBy: 'added' as const,
  pricePaid: null,
  usesSpent: 0,
  charge: null,
  soul: null,
  customName: null,
  customEnchantment: null,
  brew: null,
  addedAt: null,
  ...over,
});

describe('strikeOf', () => {
  it('reads the dice rolled on a hit', () => {
    const strike = strikeOf(get('firebite-club'))!;
    expect(strike.rolls.map((r) => r.label)).toEqual(['1d4 fire']);
    expect(strike.rolls[0].formula.dice).toEqual({ count: 1, sides: 4, modifier: 0 });
    expect(strike.consumesPiece).toBe(false);
  });

  it('keeps the text for strikes with nothing to roll (a paralyzing save)', () => {
    const strike = strikeOf(get('steel-jinkblade'))!;
    expect(strike.rolls).toEqual([]);
    expect(strike.text).toMatch(/DC 14 Willpower save/);
  });

  it('is null without a Strikes enchantment', () => {
    expect(strikeOf(get('iron-longsword'))).toBeNull();
  });

  it('uses up a piece of enchanted ammunition', () => {
    expect(strikeOf(get('arrow-of-wasting-flame'))?.consumesPiece).toBe(true);
  });
});

describe('ammunition', () => {
  const bow = (type: string) => weapons.weapons.find((w) => w.type === type)!;

  it('bows shoot arrows, crossbows bolts, other weapons nothing', () => {
    expect(ammoKind(bow('Long Bow'))).toBe('Arrow');
    expect(ammoKind(bow('Crossbow'))).toBe('Bolt');
    expect(ammoKind(bow('Longsword'))).toBeNull();
  });

  it('offers enchanted arrows for bows, not thrown stars', () => {
    expect(isAmmo(get('arrow-of-wasting-flame'), 'Arrow')).toBe(true);
    expect(isAmmo(get('arrow-of-wasting-flame'), 'Bolt')).toBe(false);
    expect(isAmmo(get('firebite-star'), 'Arrow')).toBe(false);
  });
});

describe('spendStrike', () => {
  it('spends one cost per use of charge', () => {
    const spent = spendStrike(get('firebite-club'), [doc('firebite-club', { charge: 5 })]);
    expect(spent).toEqual({
      ok: true,
      update: [{ id: 'firebite-club-doc', change: { charge: 4, usesSpent: 0 } }],
      remove: [],
      leftText: '4 of 10 uses left',
    });
  });

  it('refuses with no charge left', () => {
    expect(spendStrike(get('firebite-club'), [doc('firebite-club', { charge: 0 })])).toEqual({
      ok: false,
      reason: 'no charge left',
    });
  });

  it('takes one piece of ammunition, removing the last one', () => {
    const arrows = get('arrow-of-wasting-flame');
    expect(spendStrike(arrows, [doc('arrow-of-wasting-flame', { quantity: 3 })])).toMatchObject({
      update: [{ change: { quantity: 2 } }],
      leftText: '2 left',
    });
    expect(spendStrike(arrows, [doc('arrow-of-wasting-flame')])).toMatchObject({
      remove: ['arrow-of-wasting-flame-doc'],
      leftText: '0 left',
    });
  });

  it('spends two uses at once when overcharged (Overcharge Item)', () => {
    const spent = spendStrike(get('firebite-club'), [doc('firebite-club', { charge: 5 })], 2);
    expect(spent).toMatchObject({
      ok: true,
      update: [{ change: { charge: 3, usesSpent: 0 } }],
      leftText: '3 of 10 uses left',
    });
    expect(spendStrike(get('firebite-club'), [doc('firebite-club', { charge: 1 })], 2)).toEqual({
      ok: false,
      reason: '1 use left',
    });
  });

  it('takes two pieces of overcharged ammunition, across documents', () => {
    const arrows = get('arrow-of-wasting-flame');
    const docs = [
      { ...doc('arrow-of-wasting-flame'), id: 'a' },
      { ...doc('arrow-of-wasting-flame', { quantity: 4 }), id: 'b' },
    ];
    expect(spendStrike(arrows, docs, 2)).toMatchObject({
      ok: true,
      remove: ['a'],
      update: [{ id: 'b', change: { quantity: 3 } }],
      leftText: '3 left',
    });
    expect(spendStrike(arrows, [doc('arrow-of-wasting-flame')], 2)).toEqual({
      ok: false,
      reason: 'only 1 left',
    });
  });
});
