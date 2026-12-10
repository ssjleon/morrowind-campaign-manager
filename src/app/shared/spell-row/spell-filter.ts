/**
 * Search, filters and sorting for spell lists (the Spellbook, the sheet's Spells tab, creation). Pure (tested without Angular).
 * Search works like the Armory's: every word must appear in the name, accents ignored.
 */
import { Spell, SpellLevel, SpellSchool } from '../../models';
import { fold } from '../../rules/catalog';

export interface SpellFilters {
  search: string;
  school: SpellSchool | '';
  level: SpellLevel | '';
  group: string;
  minPrice: number | null;
  maxPrice: number | null;
}

export type SpellSort = 'name' | 'level' | 'price';

export function emptySpellFilters(): SpellFilters {
  return { search: '', school: '', level: '', group: '', minPrice: null, maxPrice: null };
}

export function filterSpells(spells: readonly Spell[], filters: SpellFilters): Spell[] {
  const words = fold(filters.search).split(/\s+/).filter(Boolean);
  return spells.filter((s) => {
    if (filters.school && s.school !== filters.school) return false;
    if (filters.level && s.level !== filters.level) return false;
    if (filters.group && s.group !== filters.group) return false;
    if (filters.minPrice !== null && s.price < filters.minPrice) return false;
    if (filters.maxPrice !== null && s.price > filters.maxPrice) return false;
    if (words.length) {
      const name = fold(s.name);
      if (!words.every((w) => name.includes(w))) return false;
    }
    return true;
  });
}

/** Ties go by name, so the order is always the same. */
export function sortSpells(spells: readonly Spell[], sort: SpellSort): Spell[] {
  const byName = (a: Spell, b: Spell) => a.name.localeCompare(b.name);
  const compare =
    sort === 'level'
      ? (a: Spell, b: Spell) => a.levelRank - b.levelRank || byName(a, b)
      : sort === 'price'
        ? (a: Spell, b: Spell) => a.price - b.price || byName(a, b)
        : byName;
  return [...spells].sort(compare);
}

/** The spell groups to offer, A-Z; only those of the chosen school when one is set. */
export function groupOptions(spells: readonly Spell[], school: SpellSchool | ''): string[] {
  const groups = spells.filter((s) => !school || s.school === school).map((s) => s.group);
  return [...new Set(groups)].sort((a, b) => a.localeCompare(b));
}

/** Spells by school, in `schoolOrder`; the order inside a school is kept. */
export function orderBySchool(spells: readonly Spell[], schoolOrder: readonly string[]): Spell[] {
  const rank = (s: Spell) => {
    const i = schoolOrder.indexOf(s.school);
    return i === -1 ? schoolOrder.length : i;
  };
  return [...spells].sort((a, b) => rank(a) - rank(b));
}

/** A run of spells on one page, under a school heading (`school` null: no heading). */
export interface SpellSection {
  school: SpellSchool | null;
  /** The school started on an earlier page ("Destruction (continued)"). */
  continued: boolean;
  spells: Spell[];
}

/**
 * The spells of one page, as sections. Grouped (sorting by name): one section per school,
 * the list already ordered by school (orderBySchool). Not grouped (by level or price): one
 * section without a heading. `before` is the last spell of the previous page, if any.
 */
export function spellSections(
  page: readonly Spell[],
  grouped: boolean,
  before: Spell | null = null,
): SpellSection[] {
  if (!grouped) return page.length ? [{ school: null, continued: false, spells: [...page] }] : [];
  const sections: SpellSection[] = [];
  for (const spell of page) {
    const last = sections.at(-1);
    if (last?.school === spell.school) {
      last.spells.push(spell);
    } else {
      const continued = !sections.length && before?.school === spell.school;
      sections.push({ school: spell.school, continued, spells: [spell] });
    }
  }
  return sections;
}
