/**
 * Constant items change the maximums of Health, magicka and fatigue. Putting one on raises a
 * maximum but never heals, taking it off lowers the current values to the new maximum. Used
 * by every write that changes what is in use: equipping, dropping, selling, breaking,
 * enchanting, bound spells, a disease's drain and its cure (SheetStore). Pure.
 */
import { CurrentResources, InventoryItem, PlayEffect, WithId } from '../../../models';
import { boundEffects } from '../../../rules/bound';
import { diseaseEffects } from '../../../rules/diseases';
import { POOLS } from '../../../rules/resources';
import { POOL_LABEL, pools } from './actions';
import type { InventoryCommit } from './armory-actions';
import type { SheetState, SheetView } from './derive';

/** The inventory after the action's writes (made items start unequipped, so they don't count). */
export function itemsAfter(
  items: readonly WithId<InventoryItem>[],
  commit: Pick<InventoryCommit, 'update' | 'remove'>,
): WithId<InventoryItem>[] {
  const changes = new Map((commit.update ?? []).map((u) => [u.id, u.change]));
  return items
    .filter((i) => !commit.remove?.includes(i.id))
    .map((i) => ({ ...i, ...changes.get(i.id) }) as WithId<InventoryItem>);
}

/** Whether what the character wears, holds or has bound, or what a disease drains, is different. */
export function gearChanged(
  before: { items: readonly WithId<InventoryItem>[]; effects: readonly PlayEffect[] },
  after: { items: readonly WithId<InventoryItem>[]; effects: readonly PlayEffect[] },
): boolean {
  const key = (x: typeof before) =>
    [
      ...x.items.filter((i) => i.equipped).map((i) => i.id),
      ...boundEffects(x.effects).map((b) => `bound:${b.id}`),
      ...diseaseEffects(x.effects)
        .filter((d) => d.symptoms)
        .map((d) => `disease:${d.id}:${JSON.stringify(d.drain)}`),
    ].join('|');
  return key(before) !== key(after);
}

export function sameResources(a: CurrentResources | null, b: CurrentResources | null): boolean {
  if (!a || !b) return a === b;
  return POOLS.every((p) => a[p] === b[p]) && a.hitDiceSpent === b.hitDiceSpent;
}

/**
 * The resources after a change of gear, and what to add to the journal line; null when no
 * maximum changes. `before` and `after` are the sheet with the old and the new gear. "Full"
 * (`resources: null`) becomes numbers first, and is null again when everything is full.
 *
 * `rested`: a long rest that also ends a bound spell. What it filled stays full.
 */
export function keepCurrent(
  state: SheetState,
  before: SheetView,
  after: SheetView,
  rested = false,
): { resources: CurrentResources | null; text: string } | null {
  const changed = POOLS.filter((p) => before.pools[p].max !== after.pools[p].max);
  if (!changed.length) return null;
  const now = pools(state, before);
  const current = { ...now };
  for (const p of changed) {
    const max = after.pools[p].max;
    current[p] = rested && now[p] === before.pools[p].max ? max : Math.min(now[p], max);
  }
  const hitDiceSpent = state.resources?.hitDiceSpent ?? 0;
  const full = !hitDiceSpent && POOLS.every((p) => current[p] === after.pools[p].max);
  const text = changed
    .map((p) => `maximum ${POOL_LABEL[p]} ${before.pools[p].max} → ${after.pools[p].max}`)
    .join(', ');
  return { resources: full ? null : { ...current, hitDiceSpent }, text };
}
