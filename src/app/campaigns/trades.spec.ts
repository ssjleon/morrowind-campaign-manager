import { InventoryItem, Trade, WithId } from '../models';
import { fullCatalog } from '../pages/character-sheet/logic/testing';
import {
  canSplit,
  completedLine,
  itemsText,
  needsAnswerFrom,
  pairId,
  picksFrom,
  picksProblem,
  receivedDoc,
  receivedId,
  sameContent,
  sortTrades,
  splitDocs,
  stillOffered,
  tradeCopy,
  tradeEvent,
  tradeItemText,
  tradeProblem,
} from './trades';

const item = (more: Partial<WithId<InventoryItem>> = {}): WithId<InventoryItem> => ({
  id: 'i1',
  catalogId: 'iron-longsword',
  quantity: 1,
  equipped: false,
  acquiredBy: 'bought',
  pricePaid: 10,
  usesSpent: 0,
  charge: null,
  soul: null,
  customName: null,
  customEnchantment: null,
  brew: null,
  addedAt: new Date(),
  ...more,
});

const trade = (more: Partial<Trade> = {}): Trade => ({
  key: 'k',
  players: ['alice', 'bob'],
  from: { uid: 'alice', characterId: 'c1', name: 'Manami' },
  to: { uid: 'bob', characterId: 'c2', name: 'Bolvyn' },
  gives: [],
  returns: [],
  givesText: '3× Iron Arrow',
  returnsText: 'nothing',
  status: 'offered',
  closedBy: null,
  createdAt: null,
  updatedAt: new Date(1000),
  ...more,
});

describe('trades', () => {
  it('has one id per pair, and ids a retry repeats', () => {
    expect(pairId('bob', 'alice')).toBe('alice_bob');
    expect(pairId('alice', 'bob')).toBe('alice_bob');
    expect(receivedId('alice_bob', 'KEY', 'to', 2)).toBe('trade~alice_bob~KEY~b~2');
  });

  it('waits for the other player, then for the first one', () => {
    expect(needsAnswerFrom(trade(), 'bob')).toBe(true);
    expect(needsAnswerFrom(trade(), 'alice')).toBe(false);
    expect(needsAnswerFrom(trade({ status: 'countered' }), 'alice')).toBe(true);
    expect(needsAnswerFrom(trade({ status: 'completed' }), 'bob')).toBe(false);
  });

  it('refuses equipped, set aside, coated, fading and already offered items, saying why', () => {
    expect(tradeProblem(item())).toBeNull();
    expect(tradeProblem(item({ equipped: true }))).toContain('unequip it first');
    expect(
      tradeProblem(item({ equipped: true }), { setAside: { i1: 'Bound Longsword' } }),
    ).toContain('Set aside by Bound Longsword');
    expect(tradeProblem(item(), { poisons: { i1: {} } })).toContain('wipe it off');
    expect(tradeProblem(item({ fades: true }))).toContain('fades');
    expect(tradeProblem(item(), { offered: new Map([['i1', 'Bob']]) })).toBe(
      'Already offered to Bob',
    );
    // Broken gear may go.
    expect(tradeProblem(item({ durability: 0 }))).toBeNull();
  });

  it('takes from the largest pile first, at most three piles', () => {
    const docs = [2, 5, 1, 1].map((quantity, i) => item({ id: `d${i}`, quantity }));
    expect(picksFrom(docs, 6)).toEqual([
      { itemId: 'd1', quantity: 5 },
      { itemId: 'd0', quantity: 1 },
    ]);
    expect(picksProblem([])).toBe('Pick at least one item');
    expect(picksProblem(picksFrom(docs, 8))).toBeNull();
    expect(picksProblem(picksFrom(docs, 9))).toContain('At most 3 items');
  });

  it('splits a stack without losing a piece or a coin, only when it is untouched', () => {
    const stack = { ...item({ quantity: 5, pricePaid: 7 }) } as unknown as Record<string, unknown>;
    const [offered, rest] = splitDocs(stack, 'i1', 2);
    expect([offered['quantity'], rest['quantity']]).toEqual([2, 3]);
    expect((offered['pricePaid'] as number) + (rest['pricePaid'] as number)).toBe(7);
    expect('from' in offered).toBe(false);
    expect(splitDocs({ ...stack, custom: {} }, 'i1', 2)[1]['from']).toBe('i1');
    expect(canSplit(item({ quantity: 5 }))).toBe(true);
    expect(canSplit(item({ quantity: 5, usesSpent: 1 }))).toBe(false);
    expect(canSplit(item({ quantity: 5, charge: 3 }))).toBe(false);
  });

  it('copies everything but the owner’s own fields, and notices any change', () => {
    const { id: _id, ...data } = item({ charge: 120, durability: 4 });
    const offered = { itemId: 'i1', item: tradeCopy({ ...data }) };
    expect(offered.item).toMatchObject({ charge: 120, durability: 4 });
    expect('pricePaid' in offered.item).toBe(false);
    expect(receivedDoc(offered)).toMatchObject({
      charge: 120,
      equipped: false,
      acquiredBy: 'added',
      pricePaid: null,
    });
    expect(stillOffered(offered, { ...data })).toBe(true);
    expect(stillOffered(offered, { ...data, charge: 80 })).toBe(false);
    expect(stillOffered(offered, { ...data, equipped: true })).toBe(false);
    expect(stillOffered(offered, { tradedTo: 'x' })).toBe(false);
    expect(stillOffered(offered, undefined)).toBe(false);
    expect(sameContent({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 1, b: null })).toBe(false);
  });

  it('describes items with what is special about them', () => {
    const sword = fullCatalog.get('iron-longsword')!;
    expect(tradeItemText(sword, item())).toBe('Iron Longsword');
    expect(tradeItemText(sword, item({ durability: 4 }))).toMatch(
      /^Iron Longsword \(durability 4\/\d+\)$/,
    );
    expect(
      tradeItemText(fullCatalog.get('grand-soul-gem'), item({ quantity: 1, soul: 300 })),
    ).toMatch(/\(soul 300\)$/);
    expect(tradeItemText(undefined, item({ quantity: 3 }))).toBe('3× iron-longsword');
    expect(itemsText(['x'.repeat(700)])).toHaveLength(600);
  });

  it('tells each side its own half, and the party only who traded', () => {
    expect(completedLine(trade(), 'from')).toMatchObject({
      text: 'Manami completed a trade with Bolvyn',
      detail: 'Gave: 3× Iron Arrow. Received: nothing.',
    });
    expect(completedLine(trade(), 'to').detail).toBe('Gave: nothing. Received: 3× Iron Arrow.');
    expect(tradeEvent(trade()).data).toEqual({ withId: 'c2', withName: 'Bolvyn' });
  });

  it('lists open trades first, then the newest', () => {
    const list = [
      trade({ key: 'old', status: 'declined', updatedAt: new Date(1) }),
      trade({ key: 'new', status: 'completed', updatedAt: new Date(9) }),
      trade({ key: 'open', updatedAt: new Date(2) }),
    ];
    expect(sortTrades(list).map((t) => t.key)).toEqual(['open', 'new', 'old']);
  });
});
