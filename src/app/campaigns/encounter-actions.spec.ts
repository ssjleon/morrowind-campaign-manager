import { CharacterInitiativeEntry, EnemyInitiativeEntry, WithId } from '../models';
import { BestiaryEntry } from './bestiary';
import {
  addEnemies,
  dmCharacterEntry,
  editEntry,
  initiativeProblem,
  moveChanges,
  ownEntry,
  revealChange,
  sortChanges,
} from './encounter-actions';
import { publicName } from './initiative-order';

const racer: BestiaryEntry = {
  key: 'creature:cliff-racer',
  kind: 'creature',
  name: 'Cliff Racer',
  subtitle: 'Beasts · level 2',
  group: 'beasts',
  type: 'beast (flying)',
  typeLine: 'Medium beast (flying)',
  color: 'beasts',
  expansion: null,
  ac: 13,
  health: 16,
  level: 2,
  agility: 14,
  initiativeMod: 2,
  advantage: false,
  search: 'cliff racer',
};

const pc = (id: string, value: number, order: number, dmSet = false) =>
  ({
    id,
    kind: 'character',
    characterId: id,
    ownerId: `u-${id}`,
    name: id,
    value,
    order,
    dmSet,
    updatedAt: null,
  }) as WithId<CharacterInitiativeEntry>;
const foe = (
  id: string,
  value: number,
  order: number,
  enemyNo: number,
  name: string | null = null,
) =>
  ({
    id,
    kind: 'enemy',
    name,
    enemyNo,
    value,
    order,
    updatedAt: null,
  }) as WithId<EnemyInitiativeEntry>;
const details = (id: string, name: string) => ({
  id,
  name,
  baseName: 'Cliff Racer',
  sourceKey: 'creature:cliff-racer',
  initiativeMod: 2,
  advantage: false,
  updatedAt: null,
});

describe('adding enemies', () => {
  it('adds them hidden, numbered, with the next enemy numbers, placed by their rolls', () => {
    const entries = [pc('a', 15, 1024), foe('old', 4, 2048, 1)];
    const { enemies, changes } = addEnemies({
      entries,
      details: [
        { ...details('old', 'Kagouti'), baseName: 'Kagouti', sourceKey: 'creature:kagouti' },
      ],
      source: racer,
      rolls: [18, 10],
      ids: ['n1', 'n2'],
      lastEnemyNo: 1,
    });
    expect(
      enemies.map((e) => [e.details.name, e.entry.name, e.entry.enemyNo, e.entry.value]),
    ).toEqual([
      ['Cliff Racer 1', null, 2, 18],
      ['Cliff Racer 2', null, 3, 10],
    ]);
    expect(enemies[0].details).toMatchObject({
      sourceKey: racer.key,
      initiativeMod: 2,
      advantage: false,
    });
    // 18 before the 15, 10 between the 15 and the 4.
    const order = [
      ...entries.map((e) => ({ id: e.id, order: e.order })),
      ...enemies.map((e) => ({ id: e.id, order: e.entry.order })),
    ].sort((x, y) => x.order - y.order);
    expect(order.map((e) => e.id)).toEqual(['n1', 'a', 'n2', 'old']);
    expect(changes).toEqual([]);
  });

  it('renames a lone one already there to "... 1" (and its public name if revealed)', () => {
    const entries = [foe('x', 12, 1024, 1, 'Cliff Racer')];
    const { enemies, changes } = addEnemies({
      entries,
      details: [details('x', 'Cliff Racer')],
      source: racer,
      rolls: [5],
      ids: ['n'],
      lastEnemyNo: 1,
    });
    expect(enemies[0].details.name).toBe('Cliff Racer 2');
    expect(changes).toEqual([
      { id: 'x', details: { name: 'Cliff Racer 1' }, entry: { name: 'Cliff Racer 1' } },
    ]);
  });
});

describe('enemy numbers are never reused in an encounter', () => {
  it('add 3, remove "Enemy 3", add 1: the new one is Enemy 4', () => {
    const first = addEnemies({
      entries: [],
      details: [],
      source: racer,
      rolls: [15, 10, 5],
      ids: ['a', 'b', 'c'],
      lastEnemyNo: 0,
    });
    expect(first.enemies.map((e) => e.entry.enemyNo)).toEqual([1, 2, 3]);
    expect(first.lastEnemyNo).toBe(3);
    // "Enemy 3" (c) is removed; the order holds Enemy 1 and Enemy 2.
    const left = first.enemies
      .filter((e) => e.id !== 'c')
      .map((e) => ({ id: e.id, kind: 'enemy' as const, ...e.entry, updatedAt: null }));
    const second = addEnemies({
      entries: left,
      details: first.enemies
        .filter((e) => e.id !== 'c')
        .map((e) => ({ id: e.id, ...e.details, updatedAt: null })),
      source: racer,
      rolls: [8],
      ids: ['d'],
      lastEnemyNo: first.lastEnemyNo,
    });
    expect(second.enemies[0].entry.enemyNo).toBe(4);
    expect(second.lastEnemyNo).toBe(4);
    const all = [
      ...left,
      { id: 'd', kind: 'enemy' as const, ...second.enemies[0].entry, updatedAt: null },
    ];
    expect(publicName(all[2], all)).toBe('Enemy 4');
  });

  it('continues after the counter even when the order is empty', () => {
    const plan = addEnemies({
      entries: [],
      details: [],
      source: racer,
      rolls: [8],
      ids: ['x'],
      lastEnemyNo: 7,
    });
    expect(plan.enemies[0].entry.enemyNo).toBe(8);
  });
});

describe("the DM's other writes", () => {
  const entries = [pc('a', 15, 1024), foe('e', 10, 2048, 1)];

  it('types a party member in, set by the DM, placed by the number', () => {
    const { entry, changes } = dmCharacterEntry(
      entries,
      { characterId: 'b', ownerId: 'u-b', name: 'Bo' },
      12,
    );
    expect(entry).toEqual({
      characterId: 'b',
      ownerId: 'u-b',
      name: 'Bo',
      value: 12,
      order: 1536,
      dmSet: true,
    });
    expect(changes).toEqual([]);
  });

  it("marks a character's entry as set by the DM when the number changes, and moves it", () => {
    expect(editEntry(entries, 'a', { value: 3 })).toEqual([
      { id: 'a', entry: { value: 3, order: 2048 + 1024, dmSet: true } },
    ]);
  });

  it('renames characters publicly, hidden enemies only in the details', () => {
    expect(editEntry(entries, 'a', { name: 'Ann' })).toEqual([{ id: 'a', entry: { name: 'Ann' } }]);
    expect(editEntry(entries, 'e', { name: 'Boss' })).toEqual([
      { id: 'e', details: { name: 'Boss' } },
    ]);
    const revealed = [foe('e', 10, 2048, 1, 'Cliff Racer')];
    expect(editEntry(revealed, 'e', { name: 'Boss' })).toEqual([
      { id: 'e', details: { name: 'Boss' }, entry: { name: 'Boss' } },
    ]);
  });

  it('re-rolling an enemy changes its number but never sets dmSet', () => {
    expect(editEntry(entries, 'e', { value: 20 })).toEqual([
      { id: 'e', entry: { value: 20, order: 0 } },
    ]);
  });

  it('reveals the real name, or hides it again', () => {
    expect(revealChange('e', details('e', 'Cliff Racer 2'), true)).toEqual({
      id: 'e',
      entry: { name: 'Cliff Racer 2' },
    });
    expect(revealChange('e', details('e', 'Cliff Racer 2'), false)).toEqual({
      id: 'e',
      entry: { name: null },
    });
  });

  it('moves and sorts with order changes only', () => {
    expect(moveChanges(entries, 'e', 0)).toEqual([{ id: 'e', entry: { order: 0 } }]);
    expect(sortChanges([pc('a', 1, 1024), pc('b', 9, 2048)])).toEqual([
      { id: 'b', entry: { order: 1024 } },
      { id: 'a', entry: { order: 2048 } },
    ]);
  });

  it('checks typed numbers', () => {
    expect(initiativeProblem(12)).toBeNull();
    expect(initiativeProblem(-20)).toBeNull();
    expect(initiativeProblem(null)).toBe('Enter a whole number.');
    expect(initiativeProblem(2.5)).toBe('Enter a whole number.');
    expect(initiativeProblem(100)).toBe('Enter a number from -20 to 99.');
  });
});

describe("the player's own entry", () => {
  it('is never set by the DM', () => {
    expect(ownEntry({ id: 'c', ownerId: 'u', name: 'Nerevar' }, 16, 512)).toEqual({
      characterId: 'c',
      ownerId: 'u',
      name: 'Nerevar',
      value: 16,
      order: 512,
      dmSet: false,
    });
  });
});
