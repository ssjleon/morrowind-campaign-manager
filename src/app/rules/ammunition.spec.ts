import { InventoryItem, WithId } from '../models';
import weaponsJson from '../../../public/data/weapons.json';
import { fullCatalog, sheetData } from '../pages/character-sheet/logic/testing';
import { customEntry } from './enchanting';
import { strikeOf } from './strikes';
import { ammoDamage, isPiece, pickUpPieces, shootPiece, spendPieces } from './ammunition';

const doc = (id: string, quantity: number, shot?: number) =>
  ({ id, quantity, ...(shot ? { shot } : {}) }) as WithId<InventoryItem>;
const get = (id: string) => fullCatalog.get(id)!;

describe('ammunition damage', () => {
  it('every arrow and bolt of the Armory has a bonus, or is Corkbulb (1 in all)', () => {
    for (const a of weaponsJson.ammunition) {
      const cork = a.name.startsWith('Corkbulb');
      expect(ammoDamage(get(a.id)), a.name).toEqual(
        cork ? { bonus: 0, total: 1 } : { bonus: Number(a.damageBonus), total: null },
      );
    }
    expect(ammoDamage(get('daedric-arrow')).bonus).toBe(3);
  });

  it('pieces are arrows, bolts and thrown weapons only', () => {
    for (const id of ['iron-arrow', 'arrow-of-wasting-flame', 'firebite-star', 'steel-dart'])
      expect(isPiece(get(id)), id).toBe(true);
    for (const id of ['long-bow', 'iron-dagger', 'firebite-club'])
      expect(isPiece(get(id)), id).toBe(false);
  });
});

it('stars and knives the player enchants with Strikes hold one use each, like arrows', () => {
  const spells = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
  const strikes = {
    kind: 'strikes' as const,
    spells: [{ spellId: 'firebite', magnitude: '1d6', duration: null }],
    fullCharge: 100,
    costPerUse: 10,
    saveDC: 11,
    spellAttack: 3,
  };
  const made = (id: string) => customEntry(get(id), 'x', 'Burning', strikes, spells);
  expect(made('steel-dart').category).toBe('ammunition');
  expect(made('steel-dart').weapon?.name).toBe('Burning');
  expect(strikeOf(made('steel-dart'))?.consumesPiece).toBe(true);
  expect(made('iron-dagger').category).toBe('weapon');
  expect(strikeOf(made('iron-dagger'))?.consumesPiece).toBe(false);
});

describe('shooting', () => {
  it('moves one piece to the used ones; the last one leaves the document behind', () => {
    expect(shootPiece([doc('a', 12)])).toEqual({
      update: [{ id: 'a', change: { quantity: 11, shot: 1 } }],
      remove: [],
      left: 11,
    });
    expect(shootPiece([doc('a', 1, 4)])).toMatchObject({
      update: [{ id: 'a', change: { quantity: 0, shot: 5 } }],
      left: 0,
    });
  });

  it('goes on with the next document, and refuses with none left', () => {
    expect(shootPiece([doc('a', 0, 2), doc('b', 3)])).toMatchObject({
      update: [{ id: 'b', change: { quantity: 2, shot: 1 } }],
    });
    expect(shootPiece([doc('a', 0, 2)])).toBeNull();
    expect(shootPiece([])).toBeNull();
  });
});

describe('an enchanted piece that hit', () => {
  it('is the one already shot: nothing more is taken from the carried ones', () => {
    expect(spendPieces([doc('a', 11, 1)], 1)).toEqual({
      ok: true,
      update: [{ id: 'a', change: { shot: null } }],
      remove: [],
      left: 11,
    });
    expect(spendPieces([doc('a', 0, 1)], 1)).toMatchObject({ remove: ['a'], left: 0 });
  });

  it('without an attack roll it is a carried one', () => {
    expect(spendPieces([doc('a', 3)], 1)).toMatchObject({
      update: [{ id: 'a', change: { quantity: 2 } }],
      left: 2,
    });
  });

  it('Overcharge takes one more of the carried ones, and says when there is none', () => {
    expect(spendPieces([doc('a', 5, 2)], 2)).toMatchObject({
      update: [{ id: 'a', change: { quantity: 4, shot: 1 } }],
    });
    expect(spendPieces([doc('a', 0, 2)], 2)).toEqual({ ok: false, reason: 'no pieces left' });
    expect(spendPieces([doc('a', 1)], 2)).toEqual({ ok: false, reason: 'only 1 left' });
  });
});

describe('picking up', () => {
  it('brings back what the player typed; the rest are lost', () => {
    expect(pickUpPieces([doc('a', 5, 4)], 3)).toEqual({
      update: [{ id: 'a', change: { quantity: 8, shot: null } }],
      remove: [],
    });
    expect(pickUpPieces([doc('a', 5, 4)], 0)).toMatchObject({
      update: [{ id: 'a', change: { shot: null } }],
    });
    expect(pickUpPieces([doc('a', 0, 4)], 0)).toMatchObject({ update: [], remove: ['a'] });
    expect(pickUpPieces([doc('a', 0, 2), doc('b', 1, 2)], 3)).toMatchObject({
      update: [
        { id: 'a', change: { quantity: 2, shot: null } },
        { id: 'b', change: { quantity: 2, shot: null } },
      ],
    });
  });

  it('never more than were used', () => {
    for (const n of [-1, 5, 1.5, NaN])
      expect(pickUpPieces([doc('a', 5, 4)], n)).toEqual({
        problem: 'Enter a whole number from 0 to 4',
      });
    expect(pickUpPieces([doc('a', 5)], 0)).toEqual({ problem: 'Nothing to pick up' });
  });
});
