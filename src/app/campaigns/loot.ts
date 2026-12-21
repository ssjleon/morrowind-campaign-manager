/**
 * "Give loot": reads an enemy's Bestiary loot line ("Goblin Shield, random goblin weapon,
 * 2d10 gold") into entries the DM can hand out. Pure.
 *
 * An entry is offered directly only when what is left after its count, a plural "s" and the
 * word "potion" is EXACTLY an Armory name; "<set> armor" lists that armor set's pieces.
 * Everything else is never guessed: a plain item name opens the custom item form with the
 * name filled in, and gold or unclear text ("random loot") stays text. loot.spec.ts fixes
 * how many of the Bestiary's entries fall in each group.
 */
import { CatalogEntry } from '../rules/catalog';
import { fold } from '../rules/fold';
import type { EnemyBlock } from './stat-block';

export interface LootEntry {
  /** As the Bestiary writes it. */
  text: string;
  /**
   * item: one Armory item; set: an armor set's pieces; form: a name the Armory doesn't have;
   * gold / text: only shown.
   */
  kind: 'item' | 'set' | 'form' | 'gold' | 'text';
  /** item: the match; set: the pieces; else empty. */
  entries: CatalogEntry[];
  /** The name without its count ("Restore health potion"), for the form. */
  name: string;
  /** What "Search the Armory" starts with. */
  search: string;
  /** How many, when the book gives a number (else 1). */
  count: number;
  /** A rolled or ranged count ("2d10", "5–11"): the DM types the number. */
  countText: string | null;
}

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };

/** Splits on commas, semicolons and "and", but never inside brackets. */
export function splitLoot(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const token of text.split(/(\(|\)|[;,]|\band\b)/)) {
    if (token === '(') depth++;
    if (token === ')') depth--;
    if (depth === 0 && /^([;,]|and)$/.test(token)) {
      out.push(current);
      current = '';
    } else {
      current += token;
    }
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Phrases that don't name one item: random picks, choices, places, descriptions. */
const UNCLEAR = [
  /\brandom\b|\bloot\b|\bstock\b|\bgoods\b|\bor\b|\bunder\b/,
  /^nothing|^—|^sometimes/,
  /\b(holds?|carries|gives)\b|\bhis (house|tower)\b/,
  /^an? (iron|steel) weapon$/,
  /enchanted (items?|ring)/,
  // "random weapon and shield": which shield isn't said.
  /^shield$/,
  // A number of something without saying which: "3 potions", "1d4 scrolls".
  /^(\d+|\d+d\d+|one|two) (potions?|scrolls?|poisons?|soul gems|stolen trinkets|ashland ingredients)$/,
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** An Armory index for matchLoot: names (folded) and armor sets. */
export interface LootIndex {
  byName: ReadonlyMap<string, CatalogEntry>;
  sets: ReadonlyMap<string, CatalogEntry[]>;
}

export function lootIndex(entries: readonly CatalogEntry[]): LootIndex {
  const byName = new Map<string, CatalogEntry>();
  const sets = new Map<string, CatalogEntry[]>();
  for (const e of entries) {
    const name = fold(e.name);
    if (!byName.has(name)) byName.set(name, e);
    // Plain pieces are "setId:slot" with the set's name as their material.
    if (e.category === 'armor' && !e.enchantment && e.id.includes(':') && e.material) {
      const set = fold(e.material);
      sets.set(set, [...(sets.get(set) ?? []), e]);
    }
  }
  return { byName, sets };
}

/** One entry of a loot line. */
export function matchLoot(text: string, index: LootIndex): LootEntry {
  // The book's * marks an item that can be stolen or bought elsewhere; brackets are notes.
  const cleaned = text
    .replace(/\*/g, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  const lower = fold(cleaned);
  const result = (kind: LootEntry['kind'], more: Partial<LootEntry> = {}): LootEntry => ({
    text,
    kind,
    entries: [],
    name: capital(cleaned),
    search: '',
    count: 1,
    countText: null,
    ...more,
  });
  if (/\bgold\b/.test(lower)) return result('gold');
  if (UNCLEAR.some((r) => r.test(lower))) return result('text');

  const counted = /^(\d+d\d+|\d+[–-]\d+|\d+|an?|one|two|three)\s+(.*)$/i.exec(cleaned);
  const amount = counted?.[1].toLowerCase() ?? '1';
  const rest = (counted ? counted[2] : cleaned).replace(/^his /i, '');
  const count = NUMBER_WORDS[amount] ?? (/^\d+$/.test(amount) ? Number(amount) : 1);
  const countText = /^(\d+d\d+|\d+[–-]\d+)$/.test(amount) ? amount : null;
  const numbers = { count, countText };
  const single = rest.replace(/ives$/, 'ife').replace(/s$/, '');
  const base = rest.replace(/ potions?$/i, '');
  for (const name of [rest, single, base]) {
    const entry = index.byName.get(fold(name));
    if (entry) return result('item', { ...numbers, entries: [entry], name: entry.name });
  }
  const set = /^(.*) armor$/.exec(fold(rest));
  const pieces = set ? index.sets.get(set[1]) : undefined;
  if (pieces) return result('set', { ...numbers, entries: pieces, name: capital(rest) });
  const plural = count > 1 || countText !== null;
  return result('form', {
    ...numbers,
    name: capital(plural ? single : rest),
    search: plural ? single.replace(/ potion$/i, '') : base,
  });
}

/** What an enemy leaves behind (creatures: Drops; people: Carries), or null. */
export function lootText(block: Pick<EnemyBlock, 'loot'>): string | null {
  return block.loot.find((l) => l.label === 'Drops' || l.label === 'Carries')?.text ?? null;
}

export function readLoot(text: string, index: LootIndex): LootEntry[] {
  return splitLoot(text).map((t) => matchLoot(t, index));
}
