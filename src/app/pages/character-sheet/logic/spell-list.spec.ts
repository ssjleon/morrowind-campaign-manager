import spellsJson from '../../../../../public/data/spells.json';
import { SpellsData } from '../../../models';
import { SpellView } from './derive';
import {
  emptySpellListFilters,
  SPELLS_TAB_PAGE_SIZE,
  spellListOptions,
  spellListPage,
} from './spell-list';

const data = spellsJson as SpellsData;
const schools = data.schools.map((s) => s.name);

function view(id: string, castProblem: string | null = null): SpellView {
  const spell = data.spells.find((s) => s.id === id)!;
  return {
    spell,
    known: { spellId: id, source: 'starting' },
    proficient: true,
    hitParts: null,
    hitBonus: null,
    saveDC: null,
    saveDCParts: null,
    damage: [],
    cost: spell.magicka,
    costParts: [{ label: 'Magicka', value: spell.magicka }],
    critMin: 20,
    autoHit: null,
    healing: null,
    overcharge: null,
    overchargeKinds: [],
    sneakAttack: null,
    notes: [],
    mastery: null,
    freeCasts: [],
    tooHigh: null,
    durationTimes: 1,
    castProblem,
  };
}

/** The first `n` spells of the book, as known spells. */
const many = (n: number) => data.spells.slice(0, n).map((s) => view(s.id));

describe('spellListPage', () => {
  it('pages 10 at a time, keeping the school sections across pages', () => {
    const views = many(25);
    const first = spellListPage(views, emptySpellListFilters(), schools, 0);
    expect(first.total).toBe(25);
    expect(first.page.items.length).toBe(SPELLS_TAB_PAGE_SIZE);
    expect(first.page.pages).toBe(3);
    const last = spellListPage(views, emptySpellListFilters(), schools, 9);
    expect(last.page.page).toBe(2);
    expect(last.page.items.length).toBe(5);
    const second = spellListPage(views, emptySpellListFilters(), schools, 1);
    const prev = first.page.items.at(-1)!.spell.school;
    expect(second.sections[0].continued).toBe(second.sections[0].school === prev);
  });

  it('orders by school, then level, then name', () => {
    const views = [view('firebite'), view('fleabite'), view('frostbite')];
    const { page } = spellListPage(views, emptySpellListFilters(), schools, 0);
    const names = page.items.map((v) => v.spell);
    for (let i = 1; i < names.length; i++) {
      const a = names[i - 1];
      const b = names[i];
      const rank = (s: typeof a) => schools.indexOf(s.school);
      expect(rank(a) < rank(b) || (rank(a) === rank(b) && a.levelRank <= b.levelRank)).toBe(true);
    }
  });

  it('searches by name words, accents ignored, and filters school and level', () => {
    const views = many(201);
    const fire = spellListPage(
      views,
      { ...emptySpellListFilters(), search: 'FIRE bite' },
      schools,
      0,
    );
    expect(fire.page.items.map((v) => v.spell.id)).toContain('firebite');
    expect(fire.page.items.every((v) => /fire/i.test(v.spell.name))).toBe(true);
    const novices = spellListPage(
      views,
      { ...emptySpellListFilters(), level: 'Novice', school: 'Destruction' },
      schools,
      0,
    );
    expect(novices.total).toBeGreaterThan(0);
    expect(
      novices.page.items.every(
        (v) => v.spell.level === 'Novice' && v.spell.school === 'Destruction',
      ),
    ).toBe(true);
  });

  it('"Castable now" keeps only spells without a cast problem', () => {
    const views = [view('firebite', 'Not enough magicka (needs 6, you have 2)'), view('frostbite')];
    const result = spellListPage(views, { ...emptySpellListFilters(), castable: true }, schools, 0);
    expect(result.page.items.map((v) => v.spell.id)).toEqual(['frostbite']);
  });

  it('is empty when nothing matches', () => {
    const result = spellListPage(
      many(5),
      { ...emptySpellListFilters(), search: 'zzz' },
      schools,
      0,
    );
    expect(result.total).toBe(0);
    expect(result.sections).toEqual([]);
  });
});

describe('spellListOptions', () => {
  it('offers only the schools and levels the character knows, in book order', () => {
    const options = spellListOptions([view('firebite'), view('frostbite')], schools);
    expect(options.schools).toEqual(['Destruction']);
    expect(options.levels).toEqual(['Novice']);
  });
});
