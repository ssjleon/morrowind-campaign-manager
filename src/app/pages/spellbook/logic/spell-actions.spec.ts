import classesJson from '../../../../../public/data/classes.json';
import spellsJson from '../../../../../public/data/spells.json';
import { ClassesData, KnownSpell, SpellsData } from '../../../models';
import { Learner, learnProblem, learnSpell } from './spell-actions';

const data = classesJson as ClassesData;
const spells = (spellsJson as SpellsData).spells;
const spell = (id: string) => spells.find((s) => s.id === id)!;

function learner(classId: string, level = 1): Learner {
  return {
    cls: data.classes.find((c) => c.id === classId)!,
    subclass: null,
    level,
    casterTracks: data.casterTracks,
  };
}

const starting: KnownSpell[] = [{ spellId: 'fleabite', source: 'starting' }];

describe('learnSpell', () => {
  it('Buy adds the spell as bought, takes its price off the gold and logs it', () => {
    // Firebite: Destruction, Novice, 60 gold.
    const result = learnSpell(
      spell('firebite'),
      learner('mage'),
      { knownSpells: starting, gold: 100 },
      'buy',
      'Manami',
    );
    expect(result).toEqual({
      learned: {
        knownSpells: [...starting, { spellId: 'firebite', source: 'bought', pricePaid: 60 }],
        gold: 40,
        log: {
          kind: 'spell',
          text: 'Manami learned Firebite (bought, 60 gold)',
          detail: 'Destruction, Novice',
          flag: null,
        },
      },
    });
  });

  it('Add is free and leaves the gold alone', () => {
    const result = learnSpell(
      spell('firebite'),
      learner('mage'),
      { knownSpells: [], gold: 0 },
      'add',
      'Manami',
    );
    expect(result).toEqual({
      learned: {
        knownSpells: [{ spellId: 'firebite', source: 'added' }],
        gold: 0,
        log: expect.objectContaining({ text: 'Manami learned Firebite (added, free)' }),
      },
    });
  });

  it('refuses to buy without enough gold (exact gold is enough)', () => {
    const state = { knownSpells: [], gold: 59 };
    expect(learnSpell(spell('firebite'), learner('mage'), state, 'buy', 'M')).toEqual({
      problem: 'Not enough gold: costs 60, you have 59',
    });
    expect(learnProblem(spell('firebite'), learner('mage'), { ...state, gold: 60 }, 'buy')).toBe(
      null,
    );
    // Adding doesn't need gold.
    expect(learnProblem(spell('firebite'), learner('mage'), state, 'add')).toBe(null);
  });

  it('checks canLearn for both Buy and Add, before the gold', () => {
    const state = { knownSpells: [], gold: 0 };
    // Evil Eye: Destruction, Apprentice; a level 1 Mage can't learn it yet.
    const reason = 'Apprentice Destruction spells need class level 3 (Full caster track)';
    expect(learnProblem(spell('evil-eye'), learner('mage'), state, 'buy')).toBe(reason);
    expect(learnSpell(spell('evil-eye'), learner('mage'), state, 'add', 'M')).toEqual({
      problem: reason,
    });
    // A Warrior: Novice spells only, in any school.
    expect(learnProblem(spell('evil-eye'), learner('warrior', 20), state, 'add')).toBe(
      "Only Novice spells in schools you aren't proficient in",
    );
    expect(learnProblem(spell('firebite'), learner('warrior'), state, 'add')).toBe(null);
  });

  it('refuses a spell the character already knows', () => {
    expect(
      learnProblem(spell('fleabite'), learner('mage'), { knownSpells: starting, gold: 999 }, 'buy'),
    ).toBe('Already known');
  });
});
