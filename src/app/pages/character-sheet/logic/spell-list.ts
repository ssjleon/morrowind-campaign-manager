/**
 * The Spells tab's list: search, school, level and "Castable now", grouped by school and
 * paged 10 at a time. Reuses the Spellbook's filter and sections. Pure.
 */
import { SpellLevel, SpellSchool } from '../../../models';
import { CatalogPage, pageOf } from '../../../rules/catalog';
import {
  emptySpellFilters,
  filterSpells,
  orderBySchool,
  spellSections,
} from '../../../shared/spell-row/spell-filter';
import { SpellView } from './derive';

export const SPELLS_TAB_PAGE_SIZE = 10;

export interface SpellListFilters {
  search: string;
  school: SpellSchool | '';
  level: SpellLevel | '';
  /** Only spells that can be cast now: enough magicka and no blocking condition. */
  castable: boolean;
}

export function emptySpellListFilters(): SpellListFilters {
  return { search: '', school: '', level: '', castable: false };
}

export interface SpellListSection {
  school: SpellSchool | null;
  continued: boolean;
  spells: SpellView[];
}

export interface SpellListPage {
  /** Every match, before paging. */
  total: number;
  page: CatalogPage<SpellView>;
  sections: SpellListSection[];
}

/** Matches by school (in `schoolOrder`), then level, then name; one page of them. */
export function spellListPage(
  views: readonly SpellView[],
  filters: SpellListFilters,
  schoolOrder: readonly string[],
  pageIndex: number,
): SpellListPage {
  const byId = new Map(views.map((v) => [v.spell.id, v]));
  const matching = filterSpells(
    views.filter((v) => !filters.castable || v.castProblem === null).map((v) => v.spell),
    {
      ...emptySpellFilters(),
      search: filters.search,
      school: filters.school,
      level: filters.level,
    },
  ).sort((a, b) => a.levelRank - b.levelRank || a.name.localeCompare(b.name));
  const ordered = orderBySchool(matching, schoolOrder);
  const page = pageOf(ordered, pageIndex, SPELLS_TAB_PAGE_SIZE);
  const before = page.page > 0 ? ordered[page.page * SPELLS_TAB_PAGE_SIZE - 1] : null;
  const sections = spellSections(page.items, true, before).map((s) => ({
    school: s.school,
    continued: s.continued,
    spells: s.spells.map((spell) => byId.get(spell.id)!),
  }));
  return {
    total: ordered.length,
    page: { ...page, items: page.items.map((spell) => byId.get(spell.id)!) },
    sections,
  };
}

/** The schools and levels the character knows spells in, for the selects. */
export function spellListOptions(
  views: readonly SpellView[],
  schoolOrder: readonly string[],
): { schools: SpellSchool[]; levels: SpellLevel[] } {
  const schools = [...new Set(views.map((v) => v.spell.school))];
  schools.sort((a, b) => schoolOrder.indexOf(a) - schoolOrder.indexOf(b));
  const levels = [...new Map(views.map((v) => [v.spell.levelRank, v.spell.level])).entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, level]) => level);
  return { schools, levels };
}
