import spellsJson from '../../../../../public/data/spells.json';
import { SpellsData } from '../../../models';
import {
  emptySpellFilters,
  filterSpells,
  groupOptions,
  orderBySchool,
  sortSpells,
  spellSections,
} from './spell-filter';

const spells = (spellsJson as SpellsData).spells;
const filter = (change: Partial<ReturnType<typeof emptySpellFilters>>) =>
  filterSpells(spells, { ...emptySpellFilters(), ...change });

describe('spell filters', () => {
  it('lists all 201 spells without filters', () => {
    expect(filter({})).toHaveLength(201);
  });

  it('searches every word in the name, ignoring case and accents', () => {
    expect(filter({ search: 'FIRE storm' }).map((s) => s.id)).toEqual(['fire-storm']);
    expect(filter({ search: 'alad' }).map((s) => s.id)).toContain('alads-caliginy');
  });

  it('filters by school, level, group and price range', () => {
    const result = filter({ school: 'Destruction', level: 'Novice', maxPrice: 60 });
    expect(result.length).toBeGreaterThan(0);
    expect(
      result.every((s) => s.school === 'Destruction' && s.level === 'Novice' && s.price <= 60),
    ).toBe(true);
    const group = spells[0].group;
    expect(filter({ group }).every((s) => s.group === group)).toBe(true);
    expect(filter({ minPrice: 800 }).every((s) => s.price >= 800)).toBe(true);
  });

  it('sorts by name, level or price, ties by name', () => {
    const names = sortSpells(spells, 'name').map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const byLevel = sortSpells(spells, 'level');
    expect(byLevel[0].levelRank).toBe(1);
    expect(byLevel.at(-1)!.levelRank).toBe(5);
    const byPrice = sortSpells(spells, 'price').map((s) => s.price);
    expect(byPrice).toEqual([...byPrice].sort((a, b) => a - b));
  });

  it('offers the groups of the chosen school only', () => {
    const all = groupOptions(spells, '');
    const destruction = groupOptions(spells, 'Destruction');
    expect(all.length).toBeGreaterThan(destruction.length);
    expect(
      destruction.every((g) => spells.some((s) => s.group === g && s.school === 'Destruction')),
    ).toBe(true);
  });

  describe('school sections', () => {
    const order = (spellsJson as SpellsData).schools.map((s) => s.name);
    const byName = orderBySchool(sortSpells(spells, 'name'), order);

    it('orders by school in the Spellbook order, by name inside each school', () => {
      const schools = [...new Set(byName.map((s) => s.school))];
      expect(schools).toEqual(order);
      const destruction = byName.filter((s) => s.school === 'Destruction').map((s) => s.name);
      expect(destruction).toEqual([...destruction].sort((a, b) => a.localeCompare(b)));
    });

    it('makes one section per school on a page, marking a school that started earlier', () => {
      const page = byName.slice(50, 100);
      const sections = spellSections(page, true, byName[49]);
      expect(sections.map((s) => s.spells.length).reduce((a, b) => a + b)).toBe(50);
      expect(new Set(sections.map((s) => s.school)).size).toBe(sections.length);
      expect(sections[0].continued).toBe(byName[49].school === byName[50].school);
      expect(sections.slice(1).every((s) => !s.continued)).toBe(true);
      expect(spellSections(byName.slice(0, 50), true)[0]).toMatchObject({
        school: 'Alteration',
        continued: false,
      });
    });

    it('puts everything in one section without a heading when not grouped', () => {
      const page = sortSpells(spells, 'price').slice(0, 50);
      expect(spellSections(page, false)).toEqual([
        { school: null, continued: false, spells: page },
      ]);
      expect(spellSections([], false)).toEqual([]);
    });
  });
});
