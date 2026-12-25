import { EnemyDetails, EnemyInitiativeEntry, PreparedEnemy, WithId } from '../models';
import { BestiaryColor, BestiaryEntry } from './bestiary';
import { addEnemySpawns, EnemySpawn } from './encounter-actions';
import { publicName } from './initiative-order';
import {
  addToRows,
  copyOf,
  duplicateName,
  enemySummary,
  fromDraft,
  fromRows,
  loadedAfter,
  loadSteps,
  preparedProblems,
  previewNames,
  resizeRow,
  resolveEnemies,
  summaryParts,
  toDraft,
  toRows,
  withColors,
} from './prepared-encounters';

const source = (
  key: string,
  name: string,
  initiativeMod = 1,
  color: BestiaryColor = 'beasts',
): BestiaryEntry => ({
  key,
  kind: 'creature',
  name,
  subtitle: '',
  group: 'beasts',
  type: 'beast',
  typeLine: 'Medium beast',
  color,
  expansion: null,
  ac: 12,
  health: 20,
  level: 1,
  agility: 12,
  initiativeMod,
  advantage: false,
  search: name.toLowerCase(),
});
const bandit = source('npc:bandit:0', 'Bandit');
const racer = source('creature:cliff-racer', 'Cliff Racer', 2);
const ghoul = source('creature:ash-ghoul', 'Ash Ghoul', 1, 'sixth-house');

const enemy = (s: BestiaryEntry, name: string | null = null, shown = false): PreparedEnemy => ({
  sourceKey: s.key,
  baseName: s.name,
  color: s.color,
  name,
  shown,
});

const find = (list: BestiaryEntry[]) => (key: string) => list.find((e) => e.key === key);

describe('rows', () => {
  const list = [enemy(racer), enemy(ghoul), enemy(racer, 'Big Racer', true), enemy(racer)];

  it('groups enemies by Bestiary entry in first-appearance order', () => {
    expect(toRows(list)).toEqual([
      {
        sourceKey: racer.key,
        baseName: 'Cliff Racer',
        color: 'beasts',
        enemies: [
          { name: '', shown: false },
          { name: 'Big Racer', shown: true },
          { name: '', shown: false },
        ],
      },
      {
        sourceKey: ghoul.key,
        baseName: 'Ash Ghoul',
        color: 'sixth-house',
        enemies: [{ name: '', shown: false }],
      },
    ]);
  });

  it('flattens back; empty or Bestiary-name custom names mean none', () => {
    const rows = toRows(list);
    rows[0].enemies[0].name = '  Cliff Racer ';
    rows[1].enemies[0].name = '  Old Ghoul  ';
    expect(fromRows(rows)).toEqual([
      enemy(racer),
      enemy(racer, 'Big Racer', true),
      enemy(racer),
      enemy(ghoul, 'Old Ghoul'),
    ]);
  });

  it('adds one more to an existing row, or a new row', () => {
    let rows = addToRows([], racer);
    rows = addToRows(rows, ghoul);
    rows = addToRows(rows, racer);
    expect(rows.map((r) => [r.baseName, r.color, r.enemies.length])).toEqual([
      ['Cliff Racer', 'beasts', 2],
      ['Ash Ghoul', 'sixth-house', 1],
    ]);
  });

  it('reads older enemies without a colour as neutral (null)', () => {
    const { color: _, ...old } = enemy(racer);
    const rows = toRows([old as PreparedEnemy]);
    expect(rows[0].color).toBeNull();
    expect(fromRows(rows)[0].color).toBeNull();
  });

  it('fills missing colours from the Bestiary on save, never changing known ones', () => {
    const rows = toRows([{ ...enemy(racer), color: null }, enemy(ghoul)]);
    const colors = new Map<string, BestiaryColor>([
      [racer.key, 'beasts'],
      [ghoul.key, 'undead'],
    ]);
    expect(withColors(rows, (key) => colors.get(key)).map((r) => r.color)).toEqual([
      'beasts',
      'sixth-house',
    ]);
    expect(withColors(rows, () => null).map((r) => r.color)).toEqual([null, 'sixth-house']);
  });

  it('resizes a row, keeping the first ones and their names', () => {
    const row = toRows([enemy(bandit, 'Leader', true), enemy(bandit)])[0];
    expect(resizeRow(row, 4).enemies).toEqual([
      { name: 'Leader', shown: true },
      { name: '', shown: false },
      { name: '', shown: false },
      { name: '', shown: false },
    ]);
    expect(resizeRow(row, 1).enemies).toEqual([{ name: 'Leader', shown: true }]);
  });
});

describe('checks', () => {
  const draft = (over: Partial<ReturnType<typeof toDraft>> = {}) => ({
    ...toDraft({ name: 'Ambush at the Foyada', notes: '', enemies: [enemy(bandit)] }),
    ...over,
  });

  it('accepts a named encounter, with or without enemies', () => {
    expect(preparedProblems(draft())).toEqual([]);
    expect(preparedProblems(draft({ rows: [] }))).toEqual([]);
  });

  it('needs a name of 1-60 characters and notes up to 5000', () => {
    expect(preparedProblems(draft({ name: '   ' }))).toEqual(['Give the encounter a name.']);
    expect(preparedProblems(draft({ name: 'x'.repeat(61) }))).toEqual([
      'The name can have at most 60 characters.',
    ]);
    expect(preparedProblems(draft({ notes: 'x'.repeat(5000) }))).toEqual([]);
    expect(preparedProblems(draft({ notes: 'x'.repeat(5001) }))).toEqual([
      'The notes can have at most 5000 characters.',
    ]);
  });

  it('limits rows, enemies per row and enemies in all', () => {
    const row = (n: number, key = 'k') => ({
      sourceKey: key,
      baseName: key,
      color: null,
      enemies: Array.from({ length: n }, () => ({ name: '', shown: false })),
    });
    expect(preparedProblems(draft({ rows: [row(0)] }))).toEqual(['k: from 1 to 20.']);
    expect(preparedProblems(draft({ rows: [row(21)] }))).toEqual(['k: from 1 to 20.']);
    expect(preparedProblems(draft({ rows: [row(20, 'a'), row(20, 'b'), row(11, 'c')] }))).toEqual([
      'At most 50 enemies in one encounter (now 51).',
    ]);
    expect(
      preparedProblems(draft({ rows: Array.from({ length: 21 }, (_, i) => row(1, `r${i}`)) })),
    ).toEqual(['At most 20 kinds of enemy.']);
    const long = row(1);
    long.enemies[0].name = 'n'.repeat(61);
    expect(preparedProblems(draft({ rows: [long] }))).toEqual([
      'k: names can have at most 60 characters.',
    ]);
  });

  it('saves the trimmed name', () => {
    expect(fromDraft(draft({ name: '  Ambush  ' })).name).toBe('Ambush');
  });
});

describe('summaries and previews', () => {
  it('summarises by Bestiary entry', () => {
    expect(enemySummary([enemy(racer), enemy(racer), enemy(ghoul), enemy(racer)])).toBe(
      '3 Cliff Racer, 1 Ash Ghoul',
    );
    expect(enemySummary([])).toBe('No enemies');
  });

  it('gives the summary parts with their saved colours (null: neutral)', () => {
    expect(summaryParts([enemy(racer), enemy(ghoul), { ...enemy(bandit), color: null }])).toEqual([
      { text: '1 Cliff Racer', color: 'beasts' },
      { text: '1 Ash Ghoul', color: 'sixth-house' },
      { text: '1 Bandit', color: null },
    ]);
    expect(summaryParts([])).toEqual([]);
  });

  it('copies keep the colours', () => {
    const data = { name: 'A', notes: '', enemies: [enemy(ghoul)] };
    expect(copyOf(data).enemies[0].color).toBe('sixth-house');
  });

  it('previews names: numbering for unnamed ones, custom names kept', () => {
    const rows = toRows([
      enemy(bandit, 'Bandit Leader'),
      enemy(bandit),
      enemy(bandit),
      enemy(ghoul),
    ]);
    expect(previewNames(rows)).toEqual([['Bandit Leader', 'Bandit 1', 'Bandit 2'], ['Ash Ghoul']]);
  });
});

describe('copies are independent', () => {
  it('copying makes new objects: changing the copy leaves the original', () => {
    const original = { name: 'Ambush', notes: 'Bandits on the ridge', enemies: [enemy(bandit)] };
    const copy = copyOf(original);
    expect(copy).toEqual(original);
    copy.enemies[0].name = 'Changed';
    copy.enemies.push(enemy(ghoul));
    copy.notes = 'Other';
    expect(original).toEqual({
      name: 'Ambush',
      notes: 'Bandits on the ridge',
      enemies: [enemy(bandit)],
    });
  });

  it('a duplicate is named "(copy)", within 60 characters', () => {
    expect(duplicateName('Ambush')).toBe('Ambush (copy)');
    const long = duplicateName('x'.repeat(60));
    expect(long.length).toBe(60);
    expect(long.endsWith(' (copy)')).toBe(true);
  });
});

describe('loading', () => {
  it('finds every Bestiary entry, or refuses with the missing ones', () => {
    expect(resolveEnemies([enemy(racer), enemy(ghoul)], find([racer, ghoul]))).toEqual({
      sources: [racer, ghoul],
    });
    expect(resolveEnemies([enemy(racer), enemy(ghoul), enemy(ghoul)], find([racer]))).toEqual({
      problem: 'Not in the Bestiary any more: Ash Ghoul.',
    });
  });

  it('replace vs add: the steps', () => {
    expect(loadSteps(false, null)).toEqual(['start', 'add']);
    expect(loadSteps(true, 'replace')).toEqual(['end', 'start', 'add']);
    expect(loadSteps(true, 'add')).toEqual(['add']);
    expect(loadSteps(true, null)).toEqual([]);
  });

  it('keeps the loaded list: a fresh start has one, Add appends (no duplicates, last 10)', () => {
    const a = { preparedId: 'a', name: 'A' };
    const b = { preparedId: 'b', name: 'B' };
    expect(loadedAfter([a], true, b)).toEqual([b]);
    expect(loadedAfter([a], false, b)).toEqual([a, b]);
    expect(loadedAfter([a, b], false, a)).toEqual([b, a]);
    const many = Array.from({ length: 10 }, (_, i) => ({ preparedId: `p${i}`, name: `${i}` }));
    expect(loadedAfter(many, false, a)).toHaveLength(10);
  });
});

describe('building the enemies of a load', () => {
  const spawnsOf = (enemies: PreparedEnemy[], rolls: number[], prefix = 'n'): EnemySpawn[] => {
    const resolved = resolveEnemies(enemies, find([bandit, racer, ghoul]));
    if (!('sources' in resolved)) throw new Error(resolved.problem);
    return enemies.map((e, i) => ({
      source: resolved.sources[i],
      roll: rolls[i],
      id: `${prefix}${i}`,
      name: e.name,
      shown: e.shown,
    }));
  };

  it('into an empty encounter: counts, custom names, numbering, shown ones public', () => {
    const plan = addEnemySpawns({
      entries: [],
      details: [],
      lastEnemyNo: 0,
      spawns: spawnsOf(
        [enemy(bandit, 'Bandit Leader', true), enemy(bandit), enemy(bandit), enemy(ghoul)],
        [17, 12, 9, 14],
      ),
    });
    expect(plan.enemies.map((e) => [e.details.name, e.entry.name, e.entry.enemyNo])).toEqual([
      ['Bandit Leader', 'Bandit Leader', 1],
      ['Bandit 1', null, 2],
      ['Bandit 2', null, 3],
      ['Ash Ghoul', null, 4],
    ]);
    expect(plan.enemies[0].details).toMatchObject({ baseName: 'Bandit', sourceKey: bandit.key });
    expect(plan.lastEnemyNo).toBe(4);
    // Placed by their rolls: 17, 14, 12, 9.
    const order = [...plan.enemies].sort((a, b) => a.entry.order - b.entry.order);
    expect(order.map((e) => e.entry.value)).toEqual([17, 14, 12, 9]);
    // Nothing else changes, and nothing is written twice.
    expect(plan.changes).toEqual([]);
  });

  it('into a running one: numbers continue (never reused), a lone existing one is renamed', () => {
    const existing: WithId<EnemyInitiativeEntry>[] = [
      {
        id: 'x',
        kind: 'enemy',
        name: 'Bandit',
        enemyNo: 3,
        value: 10,
        order: 1024,
        updatedAt: null,
      },
    ];
    const details: WithId<EnemyDetails>[] = [
      {
        id: 'x',
        name: 'Bandit',
        baseName: 'Bandit',
        sourceKey: bandit.key,
        initiativeMod: 1,
        advantage: false,
        updatedAt: null,
      },
    ];
    const plan = addEnemySpawns({
      entries: existing,
      details,
      lastEnemyNo: 5,
      spawns: spawnsOf([enemy(bandit), enemy(bandit, 'Bandit Archer')], [20, 1]),
    });
    expect(plan.enemies.map((e) => [e.details.name, e.entry.enemyNo])).toEqual([
      ['Bandit 2', 6],
      ['Bandit Archer', 7],
    ]);
    expect(plan.lastEnemyNo).toBe(7);
    // The lone "Bandit" (revealed) becomes "Bandit 1" in its details and its public entry.
    expect(plan.changes).toEqual([
      { id: 'x', details: { name: 'Bandit 1' }, entry: { name: 'Bandit 1' } },
    ]);
    // Players see hidden ones by number.
    const all = [
      ...existing,
      ...plan.enemies.map((e) => ({
        id: e.id,
        kind: 'enemy' as const,
        ...e.entry,
        updatedAt: null,
      })),
    ];
    expect(publicName(all[2], all)).toBe('Enemy 7');
  });

  it('renumbering (too-small gaps) never writes a new enemy twice', () => {
    // Two entries 1e-7 apart: placing between them renumbers everything.
    const tight: WithId<EnemyInitiativeEntry>[] = [
      { id: 'a', kind: 'enemy', name: null, enemyNo: 1, value: 10, order: 1, updatedAt: null },
      {
        id: 'b',
        kind: 'enemy',
        name: null,
        enemyNo: 2,
        value: 5,
        order: 1 + 1e-7,
        updatedAt: null,
      },
    ];
    const plan = addEnemySpawns({
      entries: tight,
      details: [],
      lastEnemyNo: 2,
      spawns: spawnsOf([enemy(racer), enemy(racer)], [7, 7]),
    });
    expect(plan.changes.map((c) => c.id).sort()).toEqual(['a', 'b']);
    const orders = [
      ...tight.map((e) => ({
        id: e.id,
        order: plan.changes.find((c) => c.id === e.id)!.entry!.order!,
      })),
      ...plan.enemies.map((e) => ({ id: e.id, order: e.entry.order })),
    ].sort((x, y) => x.order - y.order);
    expect(orders.map((o) => o.id)).toEqual(['a', 'n0', 'n1', 'b']);
  });
});
