import { CustomItem, CustomItemOf, Offer } from '../models';
import { fullCatalog, sheetData } from '../pages/character-sheet/logic/testing';
import { blankCustomItem, customItemEntry, withWeaponType } from '../rules/custom-items';
import {
  acceptedItem,
  canClear,
  giftProblem,
  needsNote,
  newOffers,
  offerLine,
  sortOffers,
} from './offers';

const spellsById = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
const armory = (id: string) => ({ entry: fullCatalog.get(id)!, custom: null });
const to = {
  playerId: 'bob',
  member: { characterId: 'char-1' },
  characterName: 'Manami',
  message: ' For you ',
};

describe('offering', () => {
  it('stacks go in one offer, up to 999; the rest one offer per piece, up to 10', () => {
    const potions = armory('bargain-restore-health');
    expect(newOffers({ ...to, gift: potions, quantity: 50 })).toMatchObject([
      { quantity: 50, message: 'For you', ownerId: 'bob', item: { custom: null } },
    ]);
    expect(giftProblem(potions.entry, 999, '')).toBeNull();
    expect(giftProblem(potions.entry, 1000, '')).toContain('1 to 999');
    const sword = armory('iron-longsword');
    expect(newOffers({ ...to, gift: sword, quantity: 3 }).map((o) => o.quantity)).toEqual([
      1, 1, 1,
    ]);
    expect(giftProblem(sword.entry, 11, '')).toContain('1 to 10');
    expect(giftProblem(sword.entry, 1, 'x'.repeat(501))).toContain('500');
  });

  it('thrown weapons stack like ammunition, from the Armory or custom', () => {
    const thrown = [...fullCatalog.values()].filter((e) => e.weapon?.properties.includes('Thrown'));
    expect(thrown.length).toBeGreaterThan(0);
    for (const entry of thrown) {
      expect(newOffers({ ...to, gift: { entry, custom: null }, quantity: 40 })).toHaveLength(1);
      expect(entry.durability).toBeNull();
    }
    const custom: CustomItem = {
      ...withWeaponType(
        blankCustomItem('weapon') as CustomItemOf<'weapon'>,
        'Throwing Knife',
        sheetData.weapons,
      ),
      name: 'Shiv',
    };
    const entry = customItemEntry(custom, 'x', { catalog: fullCatalog, spellsById });
    expect(newOffers({ ...to, gift: { entry, custom }, quantity: 40 })).toMatchObject([
      { quantity: 40, item: { catalogId: 'custom-item', name: 'Shiv', custom } },
    ]);
    expect(entry.durability).toBeNull();
  });
});

const offer = (more: Partial<Offer> = {}): Offer => ({
  characterId: 'char-1',
  ownerId: 'bob',
  characterName: 'Manami',
  item: { catalogId: 'iron-dagger', name: 'Iron Dagger', custom: null },
  quantity: 2,
  message: 'Found it',
  status: 'pending',
  noted: null,
  createdAt: new Date(1),
  updatedAt: new Date(1),
  ...more,
});

describe('answering', () => {
  it('an accepted offer becomes an ordinary, unequipped, free inventory item', () => {
    expect(acceptedItem(offer())).toMatchObject({
      catalogId: 'iron-dagger',
      quantity: 2,
      equipped: false,
      acquiredBy: 'added',
      pricePaid: null,
    });
    expect('custom' in acceptedItem(offer())).toBe(false);
  });

  it('the Journal hears of the offer, its answer, and a withdrawal only if it was seen', () => {
    expect(offerLine(offer(), 'pending')).toMatchObject({
      text: 'The DM offered Manami 2× Iron Dagger',
      detail: '“Found it”',
    });
    expect(offerLine(offer(), 'accepted')?.text).toBe('Manami accepted 2× Iron Dagger from the DM');
    expect(offerLine(offer(), 'cancelled')).toBeNull();
    expect(needsNote(offer())).toBe(true);
    expect(needsNote(offer({ noted: 'pending' }))).toBe(false);
    expect(needsNote(offer({ status: 'withdrawn', noted: 'pending' }))).toBe(true);
    expect(needsNote(offer({ status: 'withdrawn' }))).toBe(false);
  });

  it('only answered offers can be cleared, once the player was told', () => {
    expect(canClear(offer())).toBe(false);
    expect(canClear(offer({ status: 'accepted', noted: 'accepted' }))).toBe(true);
    expect(canClear(offer({ status: 'withdrawn', noted: 'pending' }))).toBe(false);
  });

  it('lists pending first, then the newest', () => {
    const list = [
      offer({ status: 'accepted', createdAt: new Date(9), quantity: 9 }),
      offer({ createdAt: new Date(1), quantity: 1 }),
      offer({ createdAt: new Date(5), quantity: 5 }),
    ];
    expect(sortOffers(list).map((o) => o.quantity)).toEqual([5, 1, 9]);
  });
});
