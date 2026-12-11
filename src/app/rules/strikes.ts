/**
 * Strikes enchantments (Armory, "Strikes"): each hit spends one use and the spell goes off
 * on the target. With no uses left the weapon hits as a normal weapon. Enchanted
 * ammunition holds one use per piece: the piece is used up. Pure.
 */
import { InventoryItem, InventoryItemChange, StrikeDamage, Weapon, WithId } from '../models';
import { CatalogEntry } from './catalog';
import { DamageFormula, parseDice } from './dice-expression';
import { chargeChange, itemUses } from './enchantment';

export interface StrikeRoll {
  /** "1d4 fire". */
  label: string;
  formula: DamageFormula;
}

export interface Strike {
  /** The enchantment's text, for effects that aren't rolled (a save, a curse...). */
  text: string;
  rolls: StrikeRoll[];
  /** Ammunition (arrows, bolts, stars, darts, knives): one piece per strike. */
  consumesPiece: boolean;
}

function strikeRoll(d: StrikeDamage): StrikeRoll | null {
  try {
    return {
      label: d.type ? `${d.dice} ${d.type}` : d.dice,
      formula: { dice: parseDice(d.dice), parts: [] },
    };
  } catch {
    return null;
  }
}

/** The item's Strikes enchantment, or null when it has none. */
export function strikeOf(entry: CatalogEntry | undefined): Strike | null {
  const e = entry?.enchantment;
  if (!entry || !e || e.kind !== 'strikes') return null;
  return {
    text: e.text,
    rolls: (e.strikeDamage ?? []).flatMap((d) => {
      const roll = strikeRoll(d);
      return roll ? [roll] : [];
    }),
    consumesPiece: entry.category === 'ammunition',
  };
}

/** The ammunition a weapon shoots: bows Arrows, crossbows Bolts; null for anything else. */
export function ammoKind(weapon: Weapon): 'Arrow' | 'Bolt' | null {
  if (!weapon.properties.includes('Ammunition')) return null;
  return weapon.type === 'Crossbow' ? 'Bolt' : 'Arrow';
}

/** Arrows or bolts of that kind with a Strikes enchantment (not thrown pieces). */
export function isStrikeAmmo(entry: CatalogEntry | undefined, kind: 'Arrow' | 'Bolt'): boolean {
  return (
    !!entry &&
    entry.category === 'ammunition' &&
    !entry.weapon &&
    entry.slot === kind &&
    !!strikeOf(entry)
  );
}

/** What spending one strike does to the item. */
export type StrikeSpend =
  | {
      ok: true;
      /** Writes on the item's documents (one batch). */
      update: { id: string; change: InventoryItemChange }[];
      remove: string[];
      /** "4 of 5 uses left", "11 left". */
      leftText: string;
    }
  | { ok: false; reason: string };

/**
 * Spends one strike (`count` 2 when it is overcharged: one extra use): a charged weapon
 * loses one cost per use each, a counted one a use each; ammunition loses one piece each
 * (and a custom bundle also one use of charge per piece, so its uses keep up with its
 * pieces). Refused when not enough is left.
 */
export function spendStrike(
  entry: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
  count = 1,
): StrikeSpend {
  const doc = docs[0];
  if (!doc) return { ok: false, reason: 'no pieces left' };
  if (entry.category === 'ammunition') {
    const pieces = docs.reduce((sum, d) => sum + d.quantity, 0);
    if (pieces < count) return { ok: false, reason: `only ${pieces} left` };
    const update: { id: string; change: InventoryItemChange }[] = [];
    const remove: string[] = [];
    let owed = count;
    for (const d of docs) {
      if (owed === 0) break;
      const take = Math.min(owed, d.quantity);
      owed -= take;
      if (take >= d.quantity) {
        remove.push(d.id);
        continue;
      }
      const change: InventoryItemChange = { quantity: d.quantity - take };
      const uses = itemUses(entry, d);
      if (uses?.kind === 'charge')
        Object.assign(change, chargeChange(Math.max(0, uses.charge - uses.cost * take), uses.full));
      update.push({ id: d.id, change });
    }
    return { ok: true, update, remove, leftText: `${pieces - count} left` };
  }
  const uses = itemUses(entry, doc);
  if (!uses) return { ok: false, reason: 'no uses to count' };
  if (uses.left < 1) return { ok: false, reason: 'no charge left' };
  if (uses.left < count) return { ok: false, reason: `${uses.left} use left` };
  const change =
    uses.kind === 'charge'
      ? chargeChange(uses.charge - uses.cost * count, uses.full)
      : { usesSpent: doc.usesSpent + count };
  return {
    ok: true,
    update: [{ id: doc.id, change }],
    remove: [],
    leftText: `${uses.left - count} of ${uses.max} uses left`,
  };
}
