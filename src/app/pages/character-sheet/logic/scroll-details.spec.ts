import spellsJson from '../../../../../public/data/spells.json';
import { SpellsData } from '../../../models';
import { customEntry } from '../../../rules/enchanting';
import { scrollDetails } from './scroll-details';
import { fullCatalog } from './testing';

const spells = (spellsJson as unknown as SpellsData).spells;
const spellsById = new Map(spells.map((s) => [s.id, s]));

describe('scrollDetails', () => {
  it('describes a bought scroll: school, facts with DC 13 / +5, the text and the read DC', () => {
    const view = scrollDetails(fullCatalog.get('scroll-of-firebite'), spellsById)!;
    expect(view.homemade).toBe(false);
    expect([view.saveDC, view.spellAttack, view.readDC]).toEqual([13, 5, 10]);
    expect(view.spells).toEqual([
      {
        name: 'Firebite',
        school: 'Destruction',
        facts: ['Novice', '1 action', 'Hit +5', '1d12 fire'],
        boundAt: null,
        description: 'Cast on a target in melee range, on hit doing 1d12 fire damage.',
      },
    ]);
  });

  it("describes a homemade scroll at its scaled strength with the maker's DC and attack", () => {
    const entry = customEntry(
      fullCatalog.get('blank-parchment')!,
      'doc-1',
      'Little Firebite',
      {
        kind: 'scroll',
        spells: [{ spellId: 'firebite', magnitude: '1d6', duration: null }],
        fullCharge: 30,
        costPerUse: 9,
        saveDC: 12,
        spellAttack: 4,
      },
      spellsById,
    );
    const view = scrollDetails(entry, spellsById)!;
    expect(view.homemade).toBe(true);
    expect([view.saveDC, view.spellAttack]).toEqual([12, 4]);
    expect(view.spells[0].facts).toEqual(['Novice', '1 action', 'Hit +4', '1d6 fire']);
    expect(view.spells[0].boundAt).toBe('1d6');
  });

  it('is null for anything but a scroll', () => {
    expect(scrollDetails(fullCatalog.get('alit-hide'), spellsById)).toBeNull();
  });
});
