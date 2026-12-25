/**
 * What the DM's and the player's initiative actions write (pure): each returns the
 * documents and changes for InitiativeBackend, built on initiative-order.ts. The rules tests
 * use these too, so the app and the rules can't disagree.
 */
import {
  CharacterEntryWrite,
  EnemyDetails,
  EntryChange,
  INITIATIVE_MAX,
  INITIATIVE_MIN,
  InitiativeEntry,
  NewEnemy,
  WithId,
} from '../models';
import { BestiaryEntry } from './bestiary';
import { freshHealth, publicOf } from './enemy-actions';
import {
  groupOf,
  moveTo,
  nextEnemyNo,
  NumberedEnemy,
  numberEnemies,
  numberingKey,
  placeByValue,
  sortByInitiative,
  withOrders,
} from './initiative-order';

type Entry = WithId<InitiativeEntry>;

/** Most enemies of one kind added at once. */
export const MAX_ADD = 20;

/** Why a typed initiative number can't be used, or null. */
export function initiativeProblem(value: number | null): string | null {
  if (value === null || !Number.isInteger(value)) return 'Enter a whole number.';
  if (value < INITIATIVE_MIN || value > INITIATIVE_MAX) {
    return `Enter a number from ${INITIATIVE_MIN} to ${INITIATIVE_MAX}.`;
  }
  return null;
}

/** Turns placement orders into changes (only for entries other than `except`). */
function orderChanges(orders: Record<string, number>, except: ReadonlySet<string>): EntryChange[] {
  return Object.entries(orders)
    .filter(([id]) => !except.has(id))
    .map(([id, order]) => ({ id, entry: { order } }));
}

/** Merges changes to the same entry. */
function merge(changes: EntryChange[]): EntryChange[] {
  const byId = new Map<string, EntryChange>();
  for (const c of changes) {
    const before = byId.get(c.id);
    byId.set(c.id, {
      id: c.id,
      ...((before?.entry || c.entry) && { entry: { ...before?.entry, ...c.entry } }),
      ...((before?.details || c.details) && { details: { ...before?.details, ...c.details } }),
    });
  }
  return [...byId.values()];
}

/** One enemy to add: its Bestiary entry, initiative roll, new id, and how it starts. */
export interface EnemySpawn {
  source: BestiaryEntry;
  /** The initiative total. */
  roll: number;
  id: string;
  /** A custom name ("Bandit Leader"), or null for the usual numbering. */
  name: string | null;
  /** Shown to players from the start (the public name is the real one). */
  shown: boolean;
}

/** An enemy as numbering sees it (a spawn only needs its source and custom name). */
interface Nameable {
  sourceKey: string;
  baseName: string;
  name: string | null;
}

/**
 * The real names of new enemies: custom names are kept; the unnamed ones of each Bestiary
 * entry are numbered with `numberEnemies`, after what the encounter already has of it (custom
 * named ones of the same kind count as "already there", so a lone unnamed one next to them is
 * "Bandit 1"). `renames` are existing enemies renamed to "... 1".
 */
export function spawnNames(
  existing: readonly NumberedEnemy[],
  spawns: readonly Nameable[],
): { names: string[]; renames: { id: string; name: string }[] } {
  const names: (string | null)[] = spawns.map((s) => s.name);
  const renames: { id: string; name: string }[] = [];
  const keys = [...new Set(spawns.map((s) => numberingKey(s.sourceKey)))];
  for (const key of keys) {
    const indices = spawns.flatMap((s, i) => (numberingKey(s.sourceKey) === key ? [i] : []));
    const baseName = spawns[indices[0]].baseName;
    const custom = indices
      .filter((i) => names[i] !== null)
      .map((i) => ({ id: `spawn:${i}`, name: names[i]!, baseName, sourceKey: key }));
    const unnamed = indices.filter((i) => names[i] === null);
    if (!unnamed.length) continue;
    const numbered = numberEnemies([...existing, ...custom], baseName, key, unnamed.length);
    unnamed.forEach((i, n) => (names[i] = numbered.names[n]));
    renames.push(...numbered.renames.filter((r) => !r.id.startsWith('spawn:')));
  }
  return { names: names as string[], renames };
}

/**
 * Adds enemies (Add enemies, or loading a prepared encounter): real names from
 * `spawnNames`, the enemy numbers after the highest ever used in the encounter
 * (`lastEnemyNo`, written back with the batch), each placed by its initiative number in the
 * order given (the DM's write may renumber the others). Hidden ones have no public name;
 * shown ones have their real name (what the rules' reveal check wants). Changes aimed at a
 * new enemy are folded into it, so the batch writes each document once.
 */
export function addEnemySpawns(input: {
  entries: readonly Entry[];
  details: readonly WithId<EnemyDetails>[];
  spawns: readonly EnemySpawn[];
  /** The encounter's counter (Encounter.lastEnemyNo). */
  lastEnemyNo: number;
}): { enemies: NewEnemy[]; changes: EntryChange[]; lastEnemyNo: number } {
  const { entries, details, spawns } = input;
  const { names, renames } = spawnNames(
    details,
    spawns.map((s) => ({ sourceKey: s.source.key, baseName: s.source.name, name: s.name })),
  );
  let list: Entry[] = [...entries];
  let changes: EntryChange[] = renames.map((r) => {
    const entry = entries.find((e) => e.id === r.id);
    const revealed = entry?.kind === 'enemy' && entry.name !== null;
    return { id: r.id, details: { name: r.name }, ...(revealed && { entry: { name: r.name } }) };
  });
  let enemyNo = nextEnemyNo(entries, input.lastEnemyNo);
  const newIds = new Set(spawns.map((s) => s.id));
  const numbers: number[] = [];
  spawns.forEach((spawn) => {
    const orders = placeByValue(list, spawn.id, spawn.roll);
    numbers.push(enemyNo);
    const entry: Entry = {
      id: spawn.id,
      kind: 'enemy',
      name: null,
      enemyNo: enemyNo++,
      value: spawn.roll,
      order: orders[spawn.id],
      updatedAt: null,
    };
    list = [...withOrders(list, orders), entry];
    changes = [...changes, ...orderChanges(orders, newIds)];
  });
  const finalOrder = new Map(list.map((e) => [e.id, e.order]));
  const enemies: NewEnemy[] = spawns.map((s, i) => {
    // Every enemy starts at the Health its Bestiary entry lists (no roll, no override).
    const health = freshHealth(s.source.health);
    return {
      id: s.id,
      entry: {
        name: s.shown ? names[i] : null,
        enemyNo: numbers[i],
        value: s.roll,
        order: finalOrder.get(s.id)!,
        ...publicOf(health, s.shown, s.source.color),
      },
      details: {
        name: names[i],
        baseName: s.source.name,
        sourceKey: s.source.key,
        initiativeMod: s.source.initiativeMod,
        advantage: s.source.advantage,
        ...health,
      },
    };
  });
  return { enemies, changes: merge(changes), lastEnemyNo: enemyNo - 1 };
}

/**
 * Adds `rolls.length` enemies of one Bestiary entry, hidden from players ("Add enemies"):
 * numbered names ("Cliff Racer 1", ...), see addEnemySpawns.
 */
export function addEnemies(input: {
  entries: readonly Entry[];
  details: readonly WithId<EnemyDetails>[];
  source: BestiaryEntry;
  rolls: readonly number[];
  ids: readonly string[];
  /** The encounter's counter (Encounter.lastEnemyNo). */
  lastEnemyNo: number;
}): { enemies: NewEnemy[]; changes: EntryChange[]; lastEnemyNo: number } {
  return addEnemySpawns({
    entries: input.entries,
    details: input.details,
    lastEnemyNo: input.lastEnemyNo,
    spawns: input.rolls.map((roll, i) => ({
      source: input.source,
      roll,
      id: input.ids[i],
      name: null,
      shown: false,
    })),
  });
}

/** The DM types a party member's number (they rolled at the table): set by the DM. */
export function dmCharacterEntry(
  entries: readonly Entry[],
  member: { characterId: string; ownerId: string; name: string },
  value: number,
): { entry: CharacterEntryWrite; changes: EntryChange[] } {
  const orders = placeByValue(entries, member.characterId, value);
  return {
    entry: { ...member, value, order: orders[member.characterId], dmSet: true },
    changes: orderChanges(orders, new Set([member.characterId])),
  };
}

/**
 * The DM changes an entry's number (typed, or an enemy re-rolled): it moves to its new
 * place; a character's entry becomes set by the DM. Changing the name: enemies keep the
 * real name in their details, and the public name only while revealed.
 */
export function editEntry(
  entries: readonly Entry[],
  id: string,
  edit: { value?: number; name?: string },
): EntryChange[] {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return [];
  const changes: EntryChange[] = [];
  if (edit.value !== undefined && edit.value !== entry.value) {
    const orders = placeByValue(entries, id, edit.value);
    // A character's creatures behind it keep its number.
    for (const other of groupOf(entries, id).slice(1)) {
      changes.push({ id: other, entry: { value: edit.value } });
    }
    changes.push({
      id,
      entry: {
        value: edit.value,
        order: orders[id],
        ...(entry.kind === 'character' && { dmSet: true }),
      },
    });
    changes.push(...orderChanges(orders, new Set([id])));
  }
  // A creature is always named after its owner.
  if (edit.name !== undefined && entry.kind !== 'creature') {
    if (entry.kind === 'character') changes.push({ id, entry: { name: edit.name } });
    else {
      changes.push({
        id,
        details: { name: edit.name },
        ...(entry.name !== null && { entry: { name: edit.name } }),
      });
    }
  }
  return merge(changes);
}

/**
 * Reveal or hide by the name alone (enemies from before part 5, without the Health fields).
 * The DM screen uses revealUpdate (enemy-actions.ts) in a transaction, which also copies the
 * conditions and the colour.
 */
export function revealChange(id: string, details: EnemyDetails, revealed: boolean): EntryChange {
  return { id, entry: { name: revealed ? details.name : null } };
}

/** Drag, Move up / Move down, or a position typed: the orders to write. */
export function moveChanges(entries: readonly Entry[], id: string, toIndex: number): EntryChange[] {
  return orderChanges(moveTo(entries, id, toIndex), new Set());
}

/** "Sort by initiative": the orders to write. */
export function sortChanges(entries: readonly Entry[]): EntryChange[] {
  return orderChanges(sortByInitiative(entries), new Set());
}

/** The player's own entry from an in-app roll (never set by the DM). */
export function ownEntry(
  character: { id: string; ownerId: string; name: string },
  value: number,
  order: number,
): CharacterEntryWrite {
  return {
    characterId: character.id,
    ownerId: character.ownerId,
    name: character.name,
    value,
    order,
    dmSet: false,
  };
}
