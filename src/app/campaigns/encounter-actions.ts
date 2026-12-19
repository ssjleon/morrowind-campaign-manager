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
import {
  moveTo,
  nextEnemyNo,
  numberEnemies,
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

/**
 * Adds `rolls.length` enemies of one Bestiary entry, hidden from players: numbered names
 * ("Cliff Racer 1", ...), the enemy numbers after the highest ever used in the encounter
 * (`lastEnemyNo`, written back with the batch), each placed by its initiative number (the
 * DM's write may renumber the others).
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
  const { entries, details, source, rolls, ids } = input;
  const { names, renames } = numberEnemies(details, source.name, source.key, rolls.length);
  let list: Entry[] = [...entries];
  let changes: EntryChange[] = renames.map((r) => {
    const entry = entries.find((e) => e.id === r.id);
    const revealed = entry?.kind === 'enemy' && entry.name !== null;
    return { id: r.id, details: { name: r.name }, ...(revealed && { entry: { name: r.name } }) };
  });
  let enemyNo = nextEnemyNo(entries, input.lastEnemyNo);
  const newIds = new Set(ids);
  const added: Entry[] = [];
  rolls.forEach((value, i) => {
    const id = ids[i];
    const orders = placeByValue(list, id, value);
    const entry: Entry = {
      id,
      kind: 'enemy',
      name: null,
      enemyNo: enemyNo++,
      value,
      order: orders[id],
      updatedAt: null,
    };
    list = [...withOrders(list, orders), entry];
    added.push(entry);
    changes = [...changes, ...orderChanges(orders, newIds)];
  });
  const finalOrder = new Map(list.map((e) => [e.id, e.order]));
  const enemies: NewEnemy[] = added.map((e, i) => ({
    id: e.id,
    entry: {
      name: null,
      enemyNo: (e as { enemyNo: number }).enemyNo,
      value: e.value,
      order: finalOrder.get(e.id)!,
    },
    details: {
      name: names[i],
      baseName: source.name,
      sourceKey: source.key,
      initiativeMod: source.initiativeMod,
      advantage: source.advantage,
    },
  }));
  return { enemies, changes: merge(changes), lastEnemyNo: enemyNo - 1 };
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
  if (edit.name !== undefined) {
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

/** Reveal (the real name becomes public) or hide an enemy. */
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
