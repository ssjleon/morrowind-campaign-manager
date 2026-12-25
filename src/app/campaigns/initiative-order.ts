/**
 * The initiative ORDER of an encounter (campaigns part 3), pure. The app never tracks
 * rounds or turns: this is only the order of the encounter's combatants.
 *
 * Every entry has an `order` number and the list is sorted by it, not by the initiative
 * number, so the DM's drags stick. A new entry (or a changed number) is placed by its
 * number: after every entry with the same or a higher number, before the first lower one,
 * so ties keep their order and the DM drags to settle them. "Sort by initiative" re-sorts
 * by number, keeping the order of ties.
 */
import { CampaignMember, CreatureInitiativeEntry, InitiativeEntry, WithId } from '../models';

type Entry = WithId<InitiativeEntry>;
type Ordered = { id: string; order: number };

/** The gap between entries when they are numbered afresh. */
export const ORDER_STEP = 1024;
/** Below this gap a midpoint is no longer safe: the DM's write renumbers everything. */
const MIN_GAP = 1e-6;

/** The order as shown: by `order`, then by id (stable for equal orders). */
export function sortedEntries<T extends Ordered>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The order number between two neighbours (null = no neighbour on that side). */
export function orderBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return ORDER_STEP;
  if (before === null) return after! - ORDER_STEP;
  if (after === null) return before + ORDER_STEP;
  return (before + after) / 2;
}

/** `count` order numbers between two neighbours, evenly spread. */
export function ordersBetween(
  before: number | null,
  after: number | null,
  count: number,
): number[] {
  const at = Array.from({ length: count }, (_, i) => i + 1);
  if (before === null && after === null) return at.map((i) => i * ORDER_STEP);
  if (before === null) return at.map((i) => after! - (count + 1 - i) * ORDER_STEP);
  if (after === null) return at.map((i) => before + i * ORDER_STEP);
  return at.map((i) => before + ((after - before) * i) / (count + 1));
}

/** The creatures of a character in the order, wherever they are. */
export function creaturesInOrder(
  list: readonly Entry[],
  characterId: string,
): WithId<CreatureInitiativeEntry>[] {
  return sortedEntries(list).filter(
    (e): e is WithId<CreatureInitiativeEntry> =>
      e.kind === 'creature' && e.characterId === characterId,
  );
}

/**
 * What moves together with entry `id`: a character and its creatures directly behind it (ones
 * the DM put elsewhere stay there). Any other entry moves alone.
 */
export function groupOf(list: readonly Entry[], id: string): string[] {
  const sorted = sortedEntries(list);
  const at = sorted.findIndex((e) => e.id === id);
  if (sorted[at]?.kind !== 'character') return [id];
  const ids = [id];
  for (const e of sorted.slice(at + 1)) {
    if (e.kind !== 'creature' || e.characterId !== id) break;
    ids.push(e.id);
  }
  return ids;
}

/** Where an initiative number goes among `sorted`: after every entry with value >= it. */
export function indexForValue(sorted: readonly Pick<Entry, 'value'>[], value: number): number {
  const index = sorted.findIndex((e) => e.value < value);
  return index === -1 ? sorted.length : index;
}

/**
 * The orders to write to put entry `id` (new or already in the list) at `index` of the
 * others: usually only its own; when the gap has become too small, every entry's.
 */
export function placeAt(
  list: readonly Ordered[],
  id: string,
  index: number,
): Record<string, number> {
  const others = sortedEntries(list.filter((e) => e.id !== id));
  const at = Math.max(0, Math.min(index, others.length));
  const before = others[at - 1]?.order ?? null;
  const after = others[at]?.order ?? null;
  const order = orderBetween(before, after);
  const tooClose =
    (before !== null && order - before < MIN_GAP) || (after !== null && after - order < MIN_GAP);
  if (!tooClose) return { [id]: order };
  const ids = others.map((e) => e.id);
  ids.splice(at, 0, id);
  return Object.fromEntries(ids.map((each, i) => [each, (i + 1) * ORDER_STEP]));
}

/** placeAt for a group: `ids` one after the other at `index` of the others. */
function placeGroupAt(
  list: readonly Ordered[],
  ids: readonly string[],
  index: number,
): Record<string, number> {
  if (ids.length === 1) return placeAt(list, ids[0], index);
  const others = sortedEntries(list.filter((e) => !ids.includes(e.id)));
  const at = Math.max(0, Math.min(index, others.length));
  const before = others[at - 1]?.order ?? null;
  const after = others[at]?.order ?? null;
  if (before === null || after === null || (after - before) / (ids.length + 1) >= MIN_GAP) {
    const orders = ordersBetween(before, after, ids.length);
    return Object.fromEntries(ids.map((id, i) => [id, orders[i]]));
  }
  const all = others.map((e) => e.id);
  all.splice(at, 0, ...ids);
  return Object.fromEntries(all.map((each, i) => [each, (i + 1) * ORDER_STEP]));
}

/** The orders to write to place entry `id` with initiative `value` by its number. */
export function placeByValue(
  list: readonly Entry[],
  id: string,
  value: number,
): Record<string, number> {
  const ids = groupOf(list, id);
  const others = sortedEntries(list.filter((e) => !ids.includes(e.id)));
  return placeGroupAt(list, ids, indexForValue(others, value));
}

/**
 * `index` among `others`, moved past a character and its creatures when it falls between them,
 * so passing a character never takes its creatures away from it. A creature may go anywhere
 * among its own character's.
 */
function outsideGroups(
  others: readonly Entry[],
  moved: Entry,
  index: number,
  down: boolean,
): number {
  const next = others[index];
  if (next?.kind !== 'creature') return index;
  const owner = next.characterId;
  if (moved.kind === 'creature' && moved.characterId === owner) return index;
  const isTheirs = (e: Entry | undefined) => e?.kind === 'creature' && e.characterId === owner;
  let start = index;
  while (isTheirs(others[start - 1])) start--;
  if (others[start - 1]?.id !== owner) return index;
  if (!down) return start - 1;
  let end = index;
  while (isTheirs(others[end])) end++;
  return end;
}

/**
 * The orders to write to move entry `id` to position `toIndex` of the whole list (a drag,
 * or Move up / Move down), or {} when it doesn't move. A character takes its creatures along.
 */
export function moveTo(
  list: readonly Entry[],
  id: string,
  toIndex: number,
): Record<string, number> {
  const sorted = sortedEntries(list);
  const from = sorted.findIndex((e) => e.id === id);
  if (from === -1) return {};
  const to = Math.max(0, Math.min(toIndex, sorted.length - 1));
  if (to === from) return {};
  const ids = groupOf(list, id);
  const others = sorted.filter((e) => !ids.includes(e.id));
  const down = to > from;
  if (ids.length === 1) {
    return placeAt(list, id, outsideGroups(others, sorted[from], to, down));
  }
  // The place among the entries that don't move with it; dropped on its own creatures counts as
  // one place down.
  const before = sorted.filter((e) => e.id !== id).slice(0, to);
  let index = before.filter((e) => !ids.includes(e.id)).length;
  if (index === from) index++;
  if (index > sorted.length - ids.length) return {};
  return placeGroupAt(list, ids, outsideGroups(others, sorted[from], index, down));
}

/**
 * "Sort by initiative": highest number first; entries with the same number keep their
 * current order. Returns only the orders that change.
 */
export function sortByInitiative(list: readonly Entry[]): Record<string, number> {
  const sorted = sortedEntries(list);
  // Array.prototype.sort is stable, so ties keep the current order.
  const byValue = [...sorted].sort((a, b) => b.value - a.value);
  const changes: Record<string, number> = {};
  byValue.forEach((e, i) => {
    const order = (i + 1) * ORDER_STEP;
    if (e.order !== order) changes[e.id] = order;
  });
  return changes;
}

/** The entries with the given orders applied (to show a change before it is saved). */
export function withOrders<T extends Ordered>(
  list: readonly T[],
  orders: Record<string, number>,
): T[] {
  return list.map((e) => (e.id in orders ? { ...e, order: orders[e.id] } : e));
}

// ---------------------------------------------------------------------------------------
// Enemies: numbering and what players see
// ---------------------------------------------------------------------------------------

/** What numbering needs to know about an enemy already in the encounter. */
export interface NumberedEnemy {
  id: string;
  name: string;
  baseName: string;
  sourceKey: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * What counts as the same kind when numbering: the Bestiary key, without a chosen race's sex
 * ("npc:guard:1:orc:female"), so male and female Orc Guards share one numbering.
 */
export function numberingKey(sourceKey: string): string {
  return sourceKey.replace(/:(?:male|female)$/, '');
}

/**
 * The names for `count` new enemies from one Bestiary entry: "Cliff Racer" for a single
 * one, "Cliff Racer 1", "Cliff Racer 2"... for several, continuing after the highest number
 * of the same kind already in the encounter. A lone unnumbered one already there becomes
 * "... 1" (`renames`), so the numbers never clash.
 */
export function numberEnemies(
  existing: readonly NumberedEnemy[],
  baseName: string,
  sourceKey: string,
  count: number,
): { names: string[]; renames: { id: string; name: string }[] } {
  const kind = numberingKey(sourceKey);
  const same = existing.filter(
    (e) => numberingKey(e.sourceKey) === kind && e.baseName === baseName,
  );
  if (!same.length && count === 1) return { names: [baseName], renames: [] };
  const pattern = new RegExp(`^${escape(baseName)} (\\d+)$`);
  let next = 1 + Math.max(0, ...same.map((e) => Number(pattern.exec(e.name)?.[1] ?? 0)));
  const renames = same
    .filter((e) => e.name === baseName)
    .map((e) => ({ id: e.id, name: `${baseName} ${next++}` }));
  const names = Array.from({ length: count }, () => `${baseName} ${next++}`);
  return { names, renames };
}

/**
 * The next enemy number: one above the highest ever used in the encounter (`lastEnemyNo`,
 * kept on the encounter document), so numbers of removed enemies are never given again.
 * The order's own numbers count too (a safety net for an encounter without the counter).
 */
export function nextEnemyNo(list: readonly Entry[], lastEnemyNo = 0): number {
  return 1 + Math.max(lastEnemyNo, ...list.map((e) => (e.kind === 'enemy' ? e.enemyNo : 0)));
}

/**
 * The name players see: a character's name; a revealed enemy's name; a hidden enemy is
 * "Enemy" when it is the only enemy, otherwise "Enemy <its number>".
 */
export function publicName(entry: InitiativeEntry, list: readonly InitiativeEntry[]): string {
  if (entry.kind !== 'enemy') return entry.name;
  if (entry.name !== null) return entry.name;
  const enemies = list.filter((e) => e.kind === 'enemy').length;
  return enemies <= 1 ? 'Enemy' : `Enemy ${entry.enemyNo}`;
}

// ---------------------------------------------------------------------------------------
// Party members
// ---------------------------------------------------------------------------------------

export interface NotRolled {
  playerId: string;
  characterId: string;
  playerName: string;
}

/** Party members whose character isn't in the order yet ("not rolled yet"). */
export function notRolled(
  members: Record<string, CampaignMember>,
  list: readonly InitiativeEntry[],
): NotRolled[] {
  const inOrder = new Set(list.map((e) => (e.kind === 'character' ? e.characterId : null)));
  return Object.entries(members)
    .filter(([, m]) => !inOrder.has(m.characterId))
    .map(([playerId, m]) => ({ playerId, characterId: m.characterId, playerName: m.playerName }))
    .sort((a, b) => a.playerName.localeCompare(b.playerName));
}

/**
 * What the player's "Add to initiative" does with a roll:
 * - add: the character isn't in the order yet;
 * - replace: it is (`previous` is its number), the player is asked first;
 * - dmSet: the DM set the number; the player can't change it.
 * `order` places the new number (players never renumber others: a midpoint is enough);
 * `creatures`: the new orders of their creatures directly behind them, which move along.
 */
export type PlayerAddPlan =
  | { kind: 'add'; order: number }
  | {
      kind: 'replace';
      previous: number;
      order: number;
      creatures?: { id: string; order: number }[];
    }
  | { kind: 'dmSet'; previous: number };

export function playerAddPlan(
  list: readonly Entry[],
  characterId: string,
  value: number,
): PlayerAddPlan {
  const mine = list.find((e) => e.id === characterId);
  if (mine?.kind === 'character' && mine.dmSet) return { kind: 'dmSet', previous: mine.value };
  const ids = groupOf(list, characterId);
  const others = sortedEntries(list.filter((e) => !ids.includes(e.id)));
  const index = indexForValue(others, value);
  const [order, ...behind] = ordersBetween(
    others[index - 1]?.order ?? null,
    others[index]?.order ?? null,
    ids.length,
  );
  if (!mine) return { kind: 'add', order };
  const creatures = behind.map((o, i) => ({ id: ids[i + 1], order: o }));
  return {
    kind: 'replace',
    previous: mine.value,
    order,
    ...(creatures.length ? { creatures } : {}),
  };
}
