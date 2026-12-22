/**
 * Bound equipment (Spellbook, Conjuration, "Bound Equipment"): spectral Daedric weapons, armor
 * and shields that a spell, a scroll or an item puts on the character. Pure.
 *
 * Nothing is written to the inventory. The active spell is one BoundEffect on the character;
 * effectiveEquipment() works out what is in use from the real equipment and the active spells.
 * What a bound item replaces stays equipped in the database and is only set aside, so ending
 * the spell (removing the effect) gives back exactly what was there. Its weight still counts.
 */
import {
  ArmorSlot,
  ArmorType,
  BoundEffect,
  BoundId,
  ClothingSlot,
  InventoryItem,
  PlayEffect,
  RollPart,
  Spell,
  WithId,
} from '../models';
import { CatalogEntry, CatalogIndex } from './catalog';
import { equippedEntries, equipProblem, usableProblem, entryOf } from './equipment';
import { Proficiencies } from './proficiencies';

interface BoundDef {
  name: string;
  kind: 'weapon' | 'shield' | 'armor';
  /** The Daedric catalog entries it has the stats of. */
  base: readonly { id: string; name: string; pieces?: 1 | 2 }[];
  hands: 0 | 1 | 2;
  /** The spell's own AC bonus, besides the armor points or the shield. */
  ac: number;
}

const weapon = (name: string, id: string, hands: 1 | 2): BoundDef => ({
  name,
  kind: 'weapon',
  base: [{ id, name }],
  hands,
  ac: 0,
});
const armor = (name: string, slot: ArmorSlot, pieces: 1 | 2 = 1): BoundDef => ({
  name,
  kind: 'armor',
  base: [{ id: `daedric:${slot}`, name, pieces }],
  hands: 0,
  ac: 0,
});

/** Every bound spell, and the single pieces the Telvanni helms summon (Armory). */
export const BOUND: Readonly<Record<BoundId, BoundDef>> = {
  armor: {
    name: 'Bound Armor',
    kind: 'armor',
    base: [
      { id: 'daedric:cuirass', name: 'Bound Cuirass' },
      { id: 'daedric:helm', name: 'Bound Helm' },
      { id: 'daedric:pauldron', name: 'Bound Pauldrons', pieces: 2 },
      { id: 'daedric:gauntlet', name: 'Bound Gauntlets', pieces: 2 },
      { id: 'daedric:greaves', name: 'Bound Greaves' },
      { id: 'daedric:boots', name: 'Bound Boots' },
    ],
    hands: 0,
    ac: 2,
  },
  shield: {
    name: 'Bound Shield',
    kind: 'shield',
    base: [{ id: 'daedric-shield', name: 'Bound Shield' }],
    hands: 1,
    ac: 1,
  },
  'battle-axe': weapon('Bound Battle Axe', 'daedric-battle-axe', 2),
  // The Spellbook: the dagger has a Tanto's stats on purpose.
  dagger: weapon('Bound Dagger', 'daedric-tanto', 1),
  longbow: weapon('Bound Longbow', 'daedric-long-bow', 2),
  longsword: weapon('Bound Longsword', 'daedric-longsword', 1),
  mace: weapon('Bound Mace', 'daedric-mace', 1),
  spear: weapon('Bound Spear', 'daedric-spear', 2),
  cuirass: armor('Bound Cuirass', 'cuirass'),
  gauntlets: armor('Bound Gauntlets', 'gauntlet', 2),
  boots: armor('Bound Boots', 'boots'),
  helm: armor('Bound Helm', 'helm'),
};

/** Each bound weapon adds this to its hit roll (Spellbook). */
export const BOUND_HIT: RollPart = { label: 'Bound', value: 1 };

export function isBound(effect: PlayEffect): effect is BoundEffect {
  return effect.target === 'bound';
}

export function boundEffects(effects: readonly PlayEffect[]): BoundEffect[] {
  return effects.filter(isBound);
}

/** The bound item a spell puts on its caster, or null. */
export function boundOfSpell(spell: Pick<Spell, 'id' | 'group'>): BoundId | null {
  if (spell.group !== 'Bound Equipment') return null;
  const id = spell.id.replace(/^bound-/, '');
  return id in BOUND ? (id as BoundId) : null;
}

/** The catalog-like entries of a bound spell: Daedric stats, no weight, durability or price. */
export function boundEntries(id: BoundId, catalog: CatalogIndex): CatalogEntry[] {
  return BOUND[id].base.flatMap((b): CatalogEntry[] => {
    const entry = catalog.get(b.id);
    if (!entry) return [];
    return [
      {
        ...entry,
        id: `bound:${id}:${b.id}`,
        name: b.name,
        price: null,
        weight: 0,
        durability: null,
        enchantCapacity: null,
        armor: entry.armor && { ...entry.armor, pieces: b.pieces ?? 1 },
        weapon: entry.weapon && {
          ...entry.weapon,
          name: b.name,
          weight: 0,
          // The Spellbook: so light that it uses Agility for damage.
          ...(id === 'longbow' ? { damageAttribute: 'agility' as const } : {}),
        },
      },
    ];
  });
}

/** An equipped thing that counts now; `bound` when a spell made it. */
export interface GearInUse {
  item: WithId<InventoryItem>;
  entry: CatalogEntry;
  bound?: BoundEffect;
}

export interface EffectiveEquipment {
  inUse: GearInUse[];
  /** Equipped items a bound item replaces: document id -> the spell's name. */
  setAside: Record<string, string>;
  /** The spells' own AC (Bound Armor +2, Bound Shield +1). */
  ac: RollPart[];
}

const slotsOf = (id: BoundId): ArmorSlot[] =>
  BOUND[id].base.map((b) => b.id.replace('daedric:', '') as ArmorSlot);
/** Gauntlets don't go over gloves nor boots over shoes, bound ones neither. */
const COVERED: Partial<Record<ClothingSlot, ArmorSlot>> = { gloves: 'gauntlet', shoes: 'boots' };

const isHeldWeapon = (e: CatalogEntry) => !!e.weapon && e.category !== 'ammunition';

/** The active bound spell whose place this worn item needs, or null. */
function replacedBy(entry: CatalogEntry, active: readonly BoundEffect[]): BoundEffect | null {
  return (
    active.find((b) => {
      const def = BOUND[b.bound];
      if (def.kind === 'weapon') return isHeldWeapon(entry) || (!!entry.shield && def.hands === 2);
      if (def.kind === 'shield')
        return !!entry.shield || (isHeldWeapon(entry) && entry.weapon!.hands === 2);
      const slot = entry.armor?.slot ?? (entry.clothingSlot && COVERED[entry.clothingSlot]);
      return !!slot && slotsOf(b.bound).includes(slot);
    }) ?? null
  );
}

/**
 * What the character really wears and holds now: the equipped items it can use, minus those
 * a bound item replaces, plus the bound items (anyone can use bound armor and shields).
 */
export function effectiveEquipment(
  items: readonly WithId<InventoryItem>[],
  effects: readonly PlayEffect[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): EffectiveEquipment {
  const active = boundEffects(effects);
  if (!active.length) {
    return { inUse: equippedEntries(items, catalog, profs), setAside: {}, ac: [] };
  }
  const boundShield = active.find((b) => b.bound === 'shield');
  const inUse: GearInUse[] = [];
  const setAside: Record<string, string> = {};
  let weapons = 0;
  for (const gear of equippedEntries(items, catalog)) {
    let by = replacedBy(gear.entry, active);
    const usable = !profs || !usableProblem(gear.entry, profs);
    // A bound shield takes the off hand: of two weapons, the second is set aside.
    if (!by && boundShield && isHeldWeapon(gear.entry) && usable && weapons++ > 0) by = boundShield;
    if (by) setAside[gear.item.id] = BOUND[by.bound].name;
    else if (usable) inUse.push(gear);
  }
  const bound = active.flatMap((b) =>
    boundEntries(b.bound, catalog).map((entry): GearInUse => ({
      item: boundItem(entry.id),
      entry,
      bound: b,
    })),
  );
  return {
    inUse: [...bound, ...inUse],
    setAside,
    ac: active.flatMap((b) =>
      BOUND[b.bound].ac ? [{ label: BOUND[b.bound].name, value: BOUND[b.bound].ac }] : [],
    ),
  };
}

/** A stand-in document, never written: the sheet's rows need an id. */
function boundItem(id: string): WithId<InventoryItem> {
  return {
    id,
    catalogId: id,
    quantity: 1,
    equipped: true,
    acquiredBy: 'added',
    pricePaid: null,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: null,
    customEnchantment: null,
    brew: null,
    addedAt: null,
  };
}

/** Bound armor counts as whichever armor type is best for the character. */
export const ARMOR_TYPES: readonly ArmorType[] = ['Light', 'Medium', 'Heavy'];

/** The active spells a new one ends: they need the same place. */
function endedBy(id: BoundId, active: readonly BoundEffect[]): BoundEffect[] {
  const def = BOUND[id];
  return active.filter((b) => {
    if (b.bound === id) return false;
    const other = BOUND[b.bound];
    if (def.kind === 'armor') return id === 'armor' && other.kind === 'armor';
    // One bound weapon at a time; both hands are shared with a bound shield.
    return other.kind !== 'armor' && (other.kind === def.kind || other.hands + def.hands > 2);
  });
}

/**
 * Checked before anything is paid. `problem`: it can't be cast (no weapon skill, or Bound
 * Armor already covers the piece). `asks`: active spells it would end that the player might
 * not expect (a two-handed weapon and a bound shield), to confirm first.
 */
export function boundCheck(
  ids: readonly BoundId[],
  effects: readonly PlayEffect[],
  catalog: CatalogIndex,
  profs: Proficiencies,
): { problem: string } | { asks: string[] } {
  const active = boundEffects(effects);
  const asks: string[] = [];
  for (const id of ids) {
    const def = BOUND[id];
    if (def.kind === 'weapon') {
      const [entry] = boundEntries(id, catalog);
      const problem = entry ? usableProblem(entry, profs) : null;
      if (problem) return { problem: `${problem}, so you can't use a ${def.name}` };
    }
    if (def.kind === 'armor' && id !== 'armor' && active.some((b) => b.bound === 'armor')) {
      return { problem: 'Bound Armor is on: it already covers this' };
    }
    asks.push(
      ...endedBy(id, active)
        .filter((b) => BOUND[b.bound].kind !== def.kind)
        .map((b) => BOUND[b.bound].name),
    );
  }
  return { asks };
}

/**
 * The effects with a bound spell added. The same one again only starts again (no duplicate);
 * spells that need the same place end (`ended`, their names).
 */
export function withBound(
  effects: readonly PlayEffect[],
  added: BoundEffect,
): { effects: PlayEffect[]; ended: string[] } {
  const gone = endedBy(added.bound, boundEffects(effects));
  const kept = effects.filter((e) => !gone.includes(e as BoundEffect));
  const same = kept.find((e) => isBound(e) && e.bound === added.bound);
  return {
    effects: same
      ? kept.map((e) => (e === same ? { ...added, id: same.id } : e))
      : [...kept, added],
    ended: gone.map((b) => BOUND[b.bound].name),
  };
}

/**
 * equipProblem() while bound spells may be active: a place a bound item fills is taken until
 * its spell ends, and what is set aside keeps its place, because it comes back.
 */
export function equipProblemWithBound(
  items: readonly WithId<InventoryItem>[],
  item: WithId<InventoryItem>,
  effects: readonly PlayEffect[],
  catalog: CatalogIndex,
  profs?: Proficiencies,
): string | null {
  const active = boundEffects(effects);
  const entry = entryOf(item, catalog);
  if (!active.length || !entry) return equipProblem(items, item, catalog, profs);
  const gear = effectiveEquipment(items, effects, catalog, profs);
  const by =
    replacedBy(entry, active)?.bound ??
    (isHeldWeapon(entry) &&
    active.some((b) => b.bound === 'shield') &&
    gear.inUse.some((g) => isHeldWeapon(g.entry))
      ? 'shield'
      : null);
  if (by) return `${BOUND[by].name} is in its place: end the spell first`;
  const problem = equipProblem(items, item, catalog, profs);
  if (!problem) return null;
  const free = items.filter((i) => !(i.id in gear.setAside));
  return equipProblem(free, item, catalog, profs)
    ? problem
    : `${problem} (your set-aside equipment comes back when the spell ends)`;
}
