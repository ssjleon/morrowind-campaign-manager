import { CharacterInitiativeEntry, EnemyInitiativeEntry, WithId } from '../models';
import {
  indexForValue,
  moveTo,
  notRolled,
  numberEnemies,
  nextEnemyNo,
  ORDER_STEP,
  placeAt,
  placeByValue,
  playerAddPlan,
  publicName,
  sortByInitiative,
  sortedEntries,
  withOrders,
} from './initiative-order';

const pc = (
  id: string,
  value: number,
  order: number,
  extra: Partial<CharacterInitiativeEntry> = {},
): WithId<CharacterInitiativeEntry> => ({
  id,
  kind: 'character',
  characterId: id,
  ownerId: `owner-${id}`,
  name: id,
  value,
  order,
  dmSet: false,
  updatedAt: null,
  ...extra,
});

const foe = (
  id: string,
  value: number,
  order: number,
  enemyNo = 1,
  name: string | null = null,
): WithId<EnemyInitiativeEntry> => ({
  id,
  kind: 'enemy',
  name,
  enemyNo,
  value,
  order,
  updatedAt: null,
});

const ids = (list: { id: string }[]) =>
  sortedEntries(list as never[]).map((e: { id: string }) => e.id);

describe('the initiative order', () => {
  const list = [pc('a', 18, 1024), pc('b', 12, 2048), foe('c', 12, 3072), pc('d', 5, 4096)];

  it('sorts by order, never by number', () => {
    expect(ids([pc('x', 1, 10), pc('y', 20, 20)])).toEqual(['x', 'y']);
  });

  describe('inserting by number', () => {
    it('puts a higher number before the lower ones', () => {
      const orders = placeByValue(list, 'new', 15);
      expect(ids(withOrders([...list, pc('new', 15, 0)], orders))).toEqual([
        'a',
        'new',
        'b',
        'c',
        'd',
      ]);
    });

    it('puts a tie after the entries with the same number (ties keep their order)', () => {
      const orders = placeByValue(list, 'new', 12);
      expect(ids(withOrders([...list, pc('new', 12, 0)], orders))).toEqual([
        'a',
        'b',
        'c',
        'new',
        'd',
      ]);
    });

    it('puts the highest first and the lowest last', () => {
      expect(placeByValue(list, 'top', 25)).toEqual({ top: 1024 - ORDER_STEP });
      expect(placeByValue(list, 'end', 1)).toEqual({ end: 4096 + ORDER_STEP });
      expect(placeByValue([], 'only', 10)).toEqual({ only: ORDER_STEP });
    });

    it('moves an entry whose number changed to its new place', () => {
      const orders = placeByValue(list, 'd', 20);
      expect(ids(withOrders(list, orders))).toEqual(['d', 'a', 'b', 'c']);
    });

    it('finds the index after every entry with the same or a higher number', () => {
      expect(indexForValue(sortedEntries(list), 12)).toBe(3);
      expect(indexForValue(sortedEntries(list), 30)).toBe(0);
    });
  });

  describe('dragging and Move up / Move down', () => {
    it('moves an entry to a position, writing only its order', () => {
      const orders = moveTo(list, 'd', 1);
      expect(Object.keys(orders)).toEqual(['d']);
      expect(ids(withOrders(list, orders))).toEqual(['a', 'd', 'b', 'c']);
    });

    it('moves down and to the end', () => {
      expect(ids(withOrders(list, moveTo(list, 'a', 1)))).toEqual(['b', 'a', 'c', 'd']);
      expect(ids(withOrders(list, moveTo(list, 'a', 3)))).toEqual(['b', 'c', 'd', 'a']);
      expect(ids(withOrders(list, moveTo(list, 'a', 99)))).toEqual(['b', 'c', 'd', 'a']);
    });

    it("does nothing when the entry stays or isn't there", () => {
      expect(moveTo(list, 'b', 1)).toEqual({});
      expect(moveTo(list, 'zz', 0)).toEqual({});
    });

    it('renumbers everything when a gap gets too small, keeping the order', () => {
      const tight = [pc('a', 10, 1), pc('b', 10, 1 + 1e-7), pc('c', 10, 3)];
      const orders = placeAt(tight, 'c', 1);
      expect(orders).toEqual({ a: 1024, c: 2048, b: 3072 });
    });

    it('survives many drags into the same gap', () => {
      let current = [pc('a', 10, 1024), pc('b', 10, 2048), pc('c', 10, 3072)];
      for (let i = 0; i < 100; i++) {
        current = withOrders(current, moveTo(current, i % 2 ? 'b' : 'c', 1));
        expect(new Set(current.map((e) => e.order)).size).toBe(3);
      }
    });
  });

  describe('Sort by initiative', () => {
    it('sorts highest first and keeps the current order of ties', () => {
      const messy = [pc('low', 3, 1), foe('tie2', 12, 2), pc('high', 20, 3), pc('tie1', 12, 4)];
      const sorted = withOrders(messy, sortByInitiative(messy));
      expect(ids(sorted)).toEqual(['high', 'tie2', 'tie1', 'low']);
    });

    it('writes nothing when already sorted', () => {
      const tidy = [pc('a', 9, 1024), pc('b', 4, 2048)];
      expect(sortByInitiative(tidy)).toEqual({});
    });
  });
});

describe('numbering enemies', () => {
  const racer = (id: string, name: string) => ({
    id,
    name,
    baseName: 'Cliff Racer',
    sourceKey: 'creature:cliff-racer',
  });

  it('leaves a single one unnumbered', () => {
    expect(numberEnemies([], 'Cliff Racer', 'creature:cliff-racer', 1)).toEqual({
      names: ['Cliff Racer'],
      renames: [],
    });
  });

  it('numbers several of the same', () => {
    expect(numberEnemies([], 'Cliff Racer', 'creature:cliff-racer', 3).names).toEqual([
      'Cliff Racer 1',
      'Cliff Racer 2',
      'Cliff Racer 3',
    ]);
  });

  it('continues after the highest number already there', () => {
    const existing = [racer('1', 'Cliff Racer 1'), racer('2', 'Cliff Racer 4')];
    expect(numberEnemies(existing, 'Cliff Racer', 'creature:cliff-racer', 2)).toEqual({
      names: ['Cliff Racer 5', 'Cliff Racer 6'],
      renames: [],
    });
  });

  it('renames a lone unnumbered one to 1 when more arrive', () => {
    expect(
      numberEnemies([racer('x', 'Cliff Racer')], 'Cliff Racer', 'creature:cliff-racer', 1),
    ).toEqual({ names: ['Cliff Racer 2'], renames: [{ id: 'x', name: 'Cliff Racer 1' }] });
  });

  it('ignores other kinds and renamed ones', () => {
    const existing = [
      { id: 'k', name: 'Kagouti 1', baseName: 'Kagouti', sourceKey: 'creature:kagouti' },
      racer('boss', 'The Big One'),
    ];
    expect(numberEnemies(existing, 'Cliff Racer', 'creature:cliff-racer', 1).names).toEqual([
      'Cliff Racer 1',
    ]);
  });
});

describe('what players see', () => {
  it('shows a lone hidden enemy as "Enemy"', () => {
    const list = [pc('a', 10, 1), foe('e', 12, 2, 1)];
    expect(publicName(list[1], list)).toBe('Enemy');
  });

  it('numbers hidden enemies when there are several', () => {
    const list = [foe('e1', 12, 1, 1), foe('e2', 9, 2, 2, 'Cliff Racer 2')];
    expect(publicName(list[0], list)).toBe('Enemy 1');
    expect(publicName(list[1], list)).toBe('Cliff Racer 2');
  });

  it('shows characters by name and continues enemy numbers after the highest', () => {
    const list = [pc('Manami', 10, 1), foe('e1', 12, 2, 1), foe('e3', 12, 3, 3)];
    expect(publicName(list[0], list)).toBe('Manami');
    expect(nextEnemyNo(list)).toBe(4);
    expect(nextEnemyNo([])).toBe(1);
    // The encounter's counter wins over what is left in the order.
    expect(nextEnemyNo(list, 9)).toBe(10);
    expect(nextEnemyNo([], 3)).toBe(4);
  });
});

describe('party members not rolled yet', () => {
  it('lists members without an entry, by player name', () => {
    const members = {
      u1: { characterId: 'c1', playerName: 'Zed' },
      u2: { characterId: 'c2', playerName: 'Ann' },
      u3: { characterId: 'c3', playerName: 'Bo' },
    };
    expect(notRolled(members, [pc('c1', 10, 1)]).map((m) => m.playerName)).toEqual(['Ann', 'Bo']);
  });
});

describe("the player's Add to initiative", () => {
  const list = [pc('a', 18, 1024), foe('e', 12, 2048)];

  it('adds a character that is not in the order, placed by its number', () => {
    expect(playerAddPlan(list, 'me', 15)).toEqual({ kind: 'add', order: 1536 });
  });

  it('replaces (after asking) when the character is already in', () => {
    const mine = [...list, pc('me', 7, 3072)];
    expect(playerAddPlan(mine, 'me', 20)).toEqual({ kind: 'replace', previous: 7, order: 0 });
  });

  it("refuses when the DM set the character's number", () => {
    const mine = [...list, pc('me', 7, 3072, { dmSet: true })];
    expect(playerAddPlan(mine, 'me', 20)).toEqual({ kind: 'dmSet', previous: 7 });
  });
});
