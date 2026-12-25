/**
 * Arrows, bolts and thrown weapons (Armory, "Ammunition" and "Thrown"): every shot or throw
 * uses one piece, hit or miss, and ordinary pieces can usually be picked up after the fight.
 *
 * On a document `quantity` is what is carried and `shot` what was used since the last pickup.
 * An enchanted piece that hits is spent for good (rules/strikes.ts takes it out of `shot`).
 * Pure.
 */
import { InventoryItem, InventoryItemChange, Weapon, WithId } from '../models';
import { CatalogEntry } from './catalog';

type Docs = readonly WithId<InventoryItem>[];

export interface PieceWrites {
  /** Writes on the documents (one batch); one with no piece left at all is removed. */
  update: { id: string; change: InventoryItemChange }[];
  remove: string[];
}

export function isThrownWeapon(weapon: Weapon | null | undefined): boolean {
  return !!weapon?.properties.includes('Thrown');
}

/** The ammunition a weapon shoots: bows Arrows, crossbows Bolts; null for anything else. */
export function ammoKind(weapon: Weapon): 'Arrow' | 'Bolt' | null {
  if (!weapon.properties.includes('Ammunition')) return null;
  return weapon.type === 'Crossbow' ? 'Bolt' : 'Arrow';
}

/** Arrows or bolts of that kind, ordinary or enchanted (not thrown pieces). */
export function isAmmo(entry: CatalogEntry | undefined, kind: 'Arrow' | 'Bolt'): boolean {
  return !!entry && entry.category === 'ammunition' && !entry.weapon && entry.slot === kind;
}

/** Arrows, bolts and thrown weapons: used piece by piece. */
export function isPiece(entry: CatalogEntry | undefined): boolean {
  return !!entry && (entry.category === 'ammunition' || isThrownWeapon(entry.weapon));
}

/** "+3" adds 3 to the bow's damage; "1 damage total" (Corkbulb) is all the damage there is. */
export function ammoDamage(entry: CatalogEntry): { bonus: number; total: number | null } {
  const total = /^(\d+) damage total$/i.exec(entry.keyStat.trim());
  if (total) return { bonus: 0, total: Number(total[1]) };
  const bonus = /^\+?\s*(\d+)$/.exec(entry.keyStat.trim());
  return { bonus: bonus ? Number(bonus[1]) : 0, total: null };
}

export function carried(docs: Docs): number {
  return docs.reduce((sum, d) => sum + d.quantity, 0);
}

/** Pieces used since the last pickup. */
export function shotCount(docs: Docs): number {
  return docs.reduce((sum, d) => sum + (d.shot ?? 0), 0);
}

/** The writes that bring each document to its new counts. */
function writes(docs: Docs, after: { quantity: number; shot: number }[]): PieceWrites {
  const out: PieceWrites = { update: [], remove: [] };
  docs.forEach((d, i) => {
    const { quantity, shot } = after[i];
    const shotBefore = d.shot ?? 0;
    if (quantity === d.quantity && shot === shotBefore) return;
    if (quantity + shot === 0) out.remove.push(d.id);
    else {
      out.update.push({
        id: d.id,
        change: {
          ...(quantity !== d.quantity ? { quantity } : {}),
          ...(shot !== shotBefore ? { shot: shot || null } : {}),
        },
      });
    }
  });
  return out;
}

const countsOf = (docs: Docs) => docs.map((d) => ({ quantity: d.quantity, shot: d.shot ?? 0 }));

/** One piece shot or thrown, from the first document that has one; null when none is left. */
export function shootPiece(docs: Docs): (PieceWrites & { left: number }) | null {
  const counts = countsOf(docs);
  const from = counts.find((c) => c.quantity > 0);
  if (!from) return null;
  from.quantity--;
  from.shot++;
  return { ...writes(docs, counts), left: carried(docs) - 1 };
}

/**
 * Enchanted pieces that hit, gone for good: the piece already shot (or one carried, when the
 * damage is rolled without an attack roll), and for `count` 2 (Overcharge Item) one more of
 * the carried ones.
 */
export function spendPieces(
  docs: Docs,
  count: number,
): (PieceWrites & { ok: true; left: number }) | { ok: false; reason: string } {
  const have = carried(docs);
  const fromShot = shotCount(docs) > 0 ? 1 : 0;
  const needed = count - fromShot;
  if (have < needed) return { ok: false, reason: have ? `only ${have} left` : 'no pieces left' };
  const counts = countsOf(docs);
  if (fromShot) counts.find((c) => c.shot > 0)!.shot--;
  for (let i = 0; i < needed; i++) counts.find((c) => c.quantity > 0)!.quantity--;
  return { ok: true, ...writes(docs, counts), left: have - needed };
}

/** Picks up `count` of the pieces used since the last pickup; the rest are lost. */
export function pickUpPieces(docs: Docs, count: number): PieceWrites | { problem: string } {
  const used = shotCount(docs);
  if (!used) return { problem: 'Nothing to pick up' };
  if (!Number.isInteger(count) || count < 0 || count > used)
    return { problem: `Enter a whole number from 0 to ${used}` };
  let left = count;
  return writes(
    docs,
    docs.map((d) => {
      const back = Math.min(left, d.shot ?? 0);
      left -= back;
      return { quantity: d.quantity + back, shot: 0 };
    }),
  );
}
