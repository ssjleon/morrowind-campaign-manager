/**
 * A shot or a throw on the sheet: the ammunition's part of an attack (Armory, "Ammunition"),
 * the pieces an attack roll uses, and picking them up again. Pure.
 */
import { InventoryItem, WithId } from '../../../models';
import {
  ammoDamage,
  isAmmo,
  isThrownWeapon,
  pickUpPieces,
  shootPiece,
} from '../../../rules/ammunition';
import { CatalogEntry } from '../../../rules/catalog';
import { formatDamage } from '../../../rules/dice-expression';
import { InventoryCommit, InventoryResult } from './armory-actions';
import { AttackView } from './derive';
import { InventoryRow, stackKey, thrownDocs } from './items';

/** The arrows or bolts picked for a bow or crossbow. */
export interface PickedAmmo {
  /** stackKey(): stays the same while the pieces are used up. */
  key: string;
  entry: CatalogEntry;
}

/** The carried arrows or bolts a weapon can shoot (also ones with only used pieces left). */
export function ammoRows(rows: readonly InventoryRow[], kind: 'Arrow' | 'Bolt'): InventoryRow[] {
  return rows.filter((r) => isAmmo(r.entry, kind));
}

/**
 * The picked row: the remembered one while the character still has it, else the first
 * ordinary kind with pieces left. Enchanted ones are never picked for the player.
 */
export function pickedRow(
  rows: readonly InventoryRow[],
  remembered: string | null,
): InventoryRow | null {
  return (
    rows.find((r) => stackKey(r.docs[0]) === remembered) ??
    rows.find((r) => !r.entry?.enchantment && r.quantity > 0) ??
    rows.find((r) => !r.entry?.enchantment) ??
    null
  );
}

/** The attack with its ammunition's damage: "Daedric Long Bow + Daedric Arrow: 1d8 + 4 + 3 + Str". */
export function withAmmo(attack: AttackView, ammo: CatalogEntry | null): AttackView {
  if (!attack.ammoKind || !ammo) return attack;
  const { bonus, total } = ammoDamage(ammo);
  if (total !== null) {
    // Corkbulb: always 1 damage in all, whatever else would add to it.
    return {
      ...attack,
      damage: {
        dice: { count: 0, sides: 1, modifier: 0 },
        parts: [{ label: ammo.name, value: total }],
      },
      damageText: String(total),
      extraDamage: [],
      critExtraDie: null,
      damageOptions: [],
      fixedDamage: true,
    };
  }
  if (!bonus) return attack;
  const { parts } = attack.damage;
  const at = parts.findIndex((p) => p.label === 'Material') + 1;
  const damage = {
    ...attack.damage,
    parts: [...parts.slice(0, at), { label: ammo.name, value: bonus }, ...parts.slice(at)],
  };
  return {
    ...attack,
    damage,
    damageText: [
      formatDamage(damage),
      ...attack.extraDamage.map((d) => formatDamage(d.formula)),
    ].join(' + '),
  };
}

/**
 * Why a shot or throw isn't a normal weapon: silver-grade or enchanted, the weapon or its
 * ammunition (Armory: "it is enough for either"). Null for a normal one, and for melee.
 */
export function notNormalText(attack: AttackView, ammo: CatalogEntry | null): string | null {
  if (!attack.ammoKind && !isThrownWeapon(attack.weapon)) return null;
  const why = (name: string, silver: boolean, enchanted: boolean) =>
    enchanted ? `${name} (enchanted)` : silver ? `${name} (silver-grade)` : null;
  const { weapon } = attack;
  const from =
    why(weapon.name, weapon.silverGrade, !!attack.enchantment) ??
    (attack.ammoKind && ammo
      ? why(ammo.name, !!ammo.silverGrade || !!ammo.weapon?.silverGrade, !!ammo.enchantment)
      : null);
  return from && `Not a normal weapon: ${from}`;
}

/** The documents an attack takes its piece from; null when it uses none (melee). */
export function pieceDocs(
  attack: AttackView,
  ammoKey: string | null,
  items: readonly WithId<InventoryItem>[],
): WithId<InventoryItem>[] | null {
  if (attack.ammoKind) return items.filter((i) => stackKey(i) === ammoKey);
  if (!isThrownWeapon(attack.weapon)) return null;
  const held = items.find((i) => i.id === attack.itemId);
  return held ? thrownDocs(items, held) : [];
}

/** Why the attack can't be made for want of a piece, or null. */
export function pieceProblem(
  attack: AttackView,
  ammo: PickedAmmo | null,
  items: readonly WithId<InventoryItem>[],
): string | null {
  const docs = pieceDocs(attack, ammo?.key ?? null, items);
  if (!docs || docs.some((d) => d.quantity > 0)) return null;
  const kind = `${attack.ammoKind?.toLowerCase()}s`;
  if (attack.ammoKind && !ammo) return `No ${kind} picked: pick or buy ${kind} first`;
  return `No ${ammo?.entry.name ?? attack.weapon.name} left`;
}

/** An attack roll uses one piece, hit or miss; null for melee weapons, which use none. */
export function shoot(input: {
  attack: AttackView;
  ammo: PickedAmmo | null;
  items: readonly WithId<InventoryItem>[];
  characterName: string;
}): InventoryResult | null {
  const { attack, ammo, items, characterName } = input;
  const docs = pieceDocs(attack, ammo?.key ?? null, items);
  if (!docs) return null;
  const spent = shootPiece(docs);
  if (!spent) return { problem: pieceProblem(attack, ammo, items) ?? 'None left' };
  const { left, ...writes } = spent;
  const text = ammo
    ? `${characterName} shot 1 ${ammo.entry.name} with ${attack.weapon.name}`
    : `${characterName} threw 1 ${attack.weapon.name}`;
  const log = { kind: 'item' as const, text: `${text} (${left} left)`, detail: null, flag: null };
  return { commit: { ...writes, log } };
}

/** "Pick up ammunition": `count` of the used pieces come back, the rest are lost. */
export function pickUp(row: InventoryRow, count: number, characterName: string): InventoryResult {
  const writes = pickUpPieces(row.docs, count);
  if ('problem' in writes) return writes;
  const lost = row.shot - count;
  const commit: InventoryCommit = {
    ...writes,
    log: {
      kind: 'item',
      text: `${characterName} picked up ${count} of ${row.shot} ${row.name}${lost ? ` (${lost} lost)` : ''}`,
      detail: null,
      flag: null,
    },
  };
  return { commit };
}
