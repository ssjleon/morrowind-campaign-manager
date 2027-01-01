/**
 * Which of a character's summons and companions the player's app adds to the initiative order,
 * updates or removes, pure. They stand right after their owner, without a roll, with the owner's
 * number. The DM may move or remove one: what the DM removed isn't put back by itself.
 */
import { CreatureView } from '../../../campaigns/creatures';
import {
  creaturesInOrder,
  groupOf,
  ordersBetween,
  sortedEntries,
} from '../../../campaigns/initiative-order';
import { CreatureEntryWrite, CreatureWrites, InitiativeEntry, WithId } from '../../../models';

/** "<characterId>~<the effect's id>". */
export const creatureEntryId = (characterId: string, effectId: string) =>
  `${characterId}~${effectId}`;

/** What everyone sees of a creature besides its name. */
interface Shown {
  bar: number;
  collapsed: boolean;
}

const same = (a: Shown | undefined, b: Shown) => a?.bar === b.bar && a.collapsed === b.collapsed;

/** What this sheet has done so far for the order it is watching. */
export interface OrderMemory {
  /** Creatures (effect ids) already dealt with while their owner is in the order. */
  handled: ReadonlySet<string>;
  /** Every creature this sheet has had: only those (and orphans at the start) are removed. */
  known: ReadonlySet<string>;
  /** The bar and mark last seen or sent, so two open sheets don't keep overwriting each other. */
  bars: ReadonlyMap<string, Shown>;
}

export interface OrderOwner {
  id: string;
  ownerId: string;
  name: string;
}

/** The entries for these creatures, right after the owner and the creatures already there. */
export function creatureEntries(
  list: readonly WithId<InitiativeEntry>[],
  owner: OrderOwner,
  creatures: readonly CreatureView[],
): CreatureEntryWrite[] {
  const sorted = sortedEntries(list);
  const mine = sorted.find((e) => e.id === owner.id);
  if (!mine) return [];
  const last = sorted.findIndex((e) => e.id === groupOf(sorted, owner.id).at(-1));
  const orders = ordersBetween(
    sorted[last].order,
    sorted[last + 1]?.order ?? null,
    creatures.length,
  );
  return creatures.map(({ effect, name, stats }, i) => ({
    id: creatureEntryId(owner.id, effect.id),
    characterId: owner.id,
    ownerId: owner.ownerId,
    creature: effect.name,
    name,
    bar: stats?.bar ?? 100,
    color: effect.color,
    ...(stats?.pools.collapsed && { collapsed: true }),
    value: mine.value,
    order: orders[i],
  }));
}

/**
 * The next writes (empty lists: nothing to do) and what to remember. `memory` null: the sheet
 * just opened or changed campaign, so creatures already here are not added (the DM may have
 * removed them) and entries of creatures that no longer exist are cleaned up.
 */
export function planCreatures(
  list: readonly WithId<InitiativeEntry>[],
  owner: OrderOwner,
  creatures: readonly CreatureView[],
  memory: OrderMemory | null,
): { writes: CreatureWrites; memory: OrderMemory } {
  const here = new Set(creatures.map((c) => c.effect.id));
  const entries = creaturesInOrder(list, owner.id);
  const effectOf = (entryId: string) => entryId.slice(owner.id.length + 1);
  const inOrder = list.some((e) => e.id === owner.id);
  const known = new Set([...(memory?.known ?? []), ...here]);

  const remove = entries
    .map((e) => e.id)
    .filter((id) => !here.has(effectOf(id)) && (!memory || memory.known.has(effectOf(id))));

  // Out of the order: whoever comes back in brings their creatures along.
  const handled = new Set(inOrder ? (memory?.handled ?? here) : []);
  const present = new Set(entries.map((e) => effectOf(e.id)));
  for (const id of present) if (inOrder) handled.add(id);
  const fresh = inOrder ? creatures.filter((c) => c.stats && !handled.has(c.effect.id)) : [];
  for (const c of fresh) handled.add(c.effect.id);

  const bars = new Map(memory?.bars ?? []);
  const changed: CreatureWrites['bars'] = [];
  for (const { effect, stats } of creatures) {
    if (!stats) continue;
    const entry = entries.find((e) => effectOf(e.id) === effect.id);
    const now: Shown = { bar: stats.bar, collapsed: stats.pools.collapsed };
    const shown = entry && { bar: entry.bar, collapsed: entry.collapsed ?? false };
    if (shown && !same(bars.get(effect.id), now) && !same(shown, now)) {
      const mark = shown.collapsed !== now.collapsed && { collapsed: now.collapsed };
      changed.push({ id: entry.id, bar: now.bar, ...mark });
    }
    if (entry || fresh.some((c) => c.effect.id === effect.id)) bars.set(effect.id, now);
  }
  return {
    writes: { add: creatureEntries(list, owner, fresh), bars: changed, remove },
    memory: { handled, known, bars },
  };
}
