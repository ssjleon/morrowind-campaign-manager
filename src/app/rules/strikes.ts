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
 * Spends one strike: a charged weapon loses one cost per use, a counted one a use;
 * ammunition loses one piece (and a custom bundle also one use of charge, so its uses
 * keep up with its pieces). Refused when nothing is left.
 */
export function spendStrike(
  entry: CatalogEntry,
  docs: readonly WithId<InventoryItem>[],
): StrikeSpend {
  const doc = docs[0];
  if (!doc) return { ok: false, reason: 'no pieces left' };
  const uses = itemUses(entry, doc);
  if (entry.category === 'ammunition') {
    const pieces = docs.reduce((sum, d) => sum + d.quantity, 0);
    const update: { id: string; change: InventoryItemChange }[] = [];
    const remove: string[] = [];
    if (doc.quantity <= 1) remove.push(doc.id);
    else {
      const change: InventoryItemChange = { quantity: doc.quantity - 1 };
      if (uses?.kind === 'charge')
        Object.assign(change, chargeChange(Math.max(0, uses.charge - uses.cost), uses.full));
      update.push({ id: doc.id, change });
    }
    return { ok: true, update, remove, leftText: `${pieces - 1} left` };
  }
  if (!uses) return { ok: false, reason: 'no uses to count' };
  if (uses.left < 1) return { ok: false, reason: 'no charge left' };
  const change =
    uses.kind === 'charge'
      ? chargeChange(uses.charge - uses.cost, uses.full)
      : { usesSpent: doc.usesSpent + 1 };
  return {
    ok: true,
    update: [{ id: doc.id, change }],
    remove: [],
    leftText: `${uses.left - 1} of ${uses.max} uses left`,
  };
}
