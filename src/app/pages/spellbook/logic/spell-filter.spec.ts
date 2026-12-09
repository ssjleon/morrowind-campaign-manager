import spellsJson from '../../../../../public/data/spells.json';
import { SpellsData } from '../../../models';
import { emptySpellFilters, filterSpells, groupOptions, sortSpells } from './spell-filter';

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
});
