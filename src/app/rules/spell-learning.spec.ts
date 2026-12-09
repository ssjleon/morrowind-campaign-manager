import classesJson from '../../../public/data/classes.json';
import spellsJson from '../../../public/data/spells.json';
import { ClassesData, SpellSchool, SpellsData } from '../models';
import { proficiencies } from './proficiencies';
import {
  canLearn,
  learnedSchoolCount,
  maxSpellRank,
  schoolAccess,
  SpellLearner,
} from './spell-learning';

const data = classesJson as ClassesData;
const tracks = data.casterTracks;
const spells = (spellsJson as SpellsData).spells;
const cls = (id: string) => data.classes.find((c) => c.id === id)!;
const spell = (id: string) => spells.find((s) => s.id === id)!;

function learner(
  classId: string,
  level: number,
  extra: { subclass?: string; known?: string[]; learned?: SpellSchool[] } = {},
): SpellLearner {
  const c = cls(classId);
  return {
    cls: c,
    subclass: extra.subclass ? c.subclasses.find((s) => s.id === extra.subclass)! : null,
    level,
    knownSpellIds: extra.known ?? [],
    learnedSchools: extra.learned,
    casterTracks: tracks,
  };
}

const ok = (spellId: string, l: SpellLearner) => canLearn(spell(spellId), l).ok;
const reason = (spellId: string, l: SpellLearner) => {
  const r = canLearn(spell(spellId), l);
  return r.ok ? null : r.reason;
};

describe('maxSpellRank (Classes, Spell levels table)', () => {
  it('follows the Full, Half and Minor tracks', () => {
    // Full: 1, 3, 6, 10, 15.
    expect([1, 2, 3, 6, 10, 14, 15].map((l) => maxSpellRank(tracks, 'Full', l))).toEqual([
      1, 1, 2, 3, 4, 4, 5,
    ]);
    // Half: 1, 4, 8, 13, never Master.
    expect([1, 4, 8, 13, 20].map((l) => maxSpellRank(tracks, 'Half', l))).toEqual([1, 2, 3, 4, 4]);
    // Minor: 3, 6, 11, 17, never Master.
    expect([2, 3, 6, 11, 17, 20].map((l) => maxSpellRank(tracks, 'Minor', l))).toEqual([
      0, 1, 2, 3, 4, 4,
    ]);
  });
});

describe('canLearn', () => {
  it('Full track (Mage): Apprentice from level 3, Master from 15', () => {
    expect(ok('fleabite', learner('mage', 1))).toBe(true);
    expect(reason('evil-eye', learner('mage', 2))).toBe(
      'Apprentice Destruction spells need class level 3 (Full caster track)',
    );
    expect(ok('evil-eye', learner('mage', 3))).toBe(true);
    expect(ok('gods-frost', learner('mage', 14))).toBe(false);
    expect(ok('gods-frost', learner('mage', 15))).toBe(true);
    // A level 1 character never learns a Master spell.
    expect(reason('summon-golden-saint', learner('mage', 1))).toBe(
      'Master Conjuration spells need class level 15 (Full caster track)',
    );
  });

  it('Full track only in the class schools (Sorcerer has no Illusion or Restoration)', () => {
    expect(ok('bound-shield', learner('sorcerer', 3))).toBe(true);
    expect(ok('calm-creature', learner('sorcerer', 20))).toBe(false);
    expect(ok('crying-eye', learner('sorcerer', 1))).toBe(true);
  });

  it('Half track (Bard): Illusion Apprentice from 4, Expert from 13, never Master', () => {
    expect(ok('calm-creature', learner('bard', 3))).toBe(false);
    expect(ok('calm-creature', learner('bard', 4))).toBe(true);
    expect(ok('demoralize-creature', learner('bard', 8))).toBe(true);
    expect(ok('medusas-gaze', learner('bard', 12))).toBe(false);
    expect(ok('medusas-gaze', learner('bard', 13))).toBe(true);
  });

  it('says when a track never reaches a spell level', () => {
    // No Master Illusion spell exists; use Conjuration through a Minor subclass.
    expect(reason('summon-golden-saint', learner('archer', 20, { subclass: 'witchhunter' }))).toBe(
      'The Minor caster track never reaches Master spells',
    );
  });

  it('only Novice spells in schools without proficiency, at any level, without proficiency', () => {
    const warrior = learner('warrior', 1);
    expect(canLearn(spell('fleabite'), warrior)).toEqual({
      ok: true,
      note: 'Not your school: cast without your proficiency bonus',
    });
    expect(reason('evil-eye', learner('warrior', 20))).toBe(
      "Only Novice spells in schools you aren't proficient in",
    );
    expect(ok('rilms-gift', learner('mage', 20))).toBe(true);
  });

  it('subclass grants (Crusader: Restoration on the Minor track) count from level 3', () => {
    // Before level 3 the subclass doesn't count: Novice only, like any other school.
    expect(ok('rilms-cure', learner('warrior', 2, { subclass: 'crusader' }))).toBe(true);
    expect(ok('rilms-gift', learner('warrior', 5, { subclass: 'crusader' }))).toBe(false);
    expect(reason('rilms-gift', learner('warrior', 5, { subclass: 'crusader' }))).toBe(
      'Apprentice Restoration spells need class level 6 (Minor caster track)',
    );
    expect(ok('rilms-gift', learner('warrior', 6, { subclass: 'crusader' }))).toBe(true);
    expect(ok('panacea', learner('warrior', 11, { subclass: 'crusader' }))).toBe(true);
    // The grant is only Restoration.
    expect(ok('evil-eye', learner('warrior', 20, { subclass: 'crusader' }))).toBe(false);
    expect(
      schoolAccess(learner('warrior', 3, { subclass: 'crusader' })).get('Restoration'),
    ).toEqual({ via: 'subclass', track: 'Minor', maxRank: 1 });
  });

  it('Nightblade: three schools on the Minor track', () => {
    const nightblade = learner('assassin', 6, { subclass: 'nightblade' });
    expect(
      ['Illusion', 'Mysticism', 'Alteration'].map(
        (s) => schoolAccess(nightblade).get(s as SpellSchool)?.maxRank,
      ),
    ).toEqual([2, 2, 2]);
    expect(ok('purge-magic', nightblade)).toBe(true);
  });

  it('Bard Learned: one extra school at 10, a second at 15, Novice and Apprentice only', () => {
    const bard = cls('bard');
    expect([9, 10, 14, 15].map((l) => learnedSchoolCount(bard, l))).toEqual([0, 1, 1, 2]);
    expect(learnedSchoolCount(cls('mage'), 20)).toBe(0);

    // Level 9: Learned doesn't exist yet.
    expect(ok('evil-eye', learner('bard', 9, { learned: ['Destruction'] }))).toBe(false);
    // Level 10: Apprentice yes, Journeyman no.
    const ten = learner('bard', 10, { learned: ['Destruction', 'Restoration'] });
    expect(canLearn(spell('evil-eye'), ten)).toEqual({
      ok: true,
      note: 'Learned: cast without your proficiency bonus',
    });
    expect(reason('cruel-firebloom', ten)).toBe(
      'Learned schools allow only Novice and Apprentice spells',
    );
    // The second school only from 15.
    expect(ok('rilms-gift', ten)).toBe(false);
    expect(ok('rilms-gift', learner('bard', 15, { learned: ['Destruction', 'Restoration'] }))).toBe(
      true,
    );
  });

  it('Learned is for learning only: casting stays without proficiency', () => {
    const bard = learner('bard', 15, { learned: ['Destruction'] });
    expect(schoolAccess(bard).get('Destruction')?.via).toBe('learned');
    const profs = proficiencies({
      cls: bard.cls,
      subclass: null,
      level: 15,
      chosenSkills: [],
      expertiseSkills: [],
      modifiers: [],
    });
    expect(profs.schools).toEqual(['Illusion']);
  });

  it("refuses a spell that's already known", () => {
    expect(reason('fleabite', learner('mage', 1, { known: ['fleabite'] }))).toBe('Already known');
  });
});
