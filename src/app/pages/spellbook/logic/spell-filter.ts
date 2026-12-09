/**
 * Search, filters and sorting for the Spellbook page. Pure (tested without Angular).
 * Search works like the Armory's: every word must appear in the name, accents ignored.
 */
import { Spell, SpellLevel, SpellSchool } from '../../../models';
import { fold } from '../../../rules/catalog';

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
