import classesJson from '../../../public/data/classes.json';
import spellsJson from '../../../public/data/spells.json';
import {
  AttributeScores,
  ClassesData,
  FeatureChoice,
  LevelEntry,
  SpellsData,
  SpellSchool,
} from '../models';
import {
  asiProblem,
  asiText,
  ChoiceContext,
  choiceOptions,
  choiceProblem,
  featuresAt,
  healthProblem,
  historyAfterLevelDown,
  historyAfterLevelUp,
  isAsiLevel,
  levelSlots,
  levelState,
} from './levels';
import { levelHealth, maxHealth } from './max-health';

const data = classesJson as ClassesData;
const spells = (spellsJson as SpellsData).spells;
const cls = (id: string) => data.classes.find((c) => c.id === id)!;
const mage = cls('mage');
const bard = cls('bard');
const barbarian = cls('barbarian');

/** Entries 2..level, average d8 health, with `picks` merged in by level. */
function history(
  level: number,
  picks: Record<number, Partial<LevelEntry>> = {},
): Record<string, LevelEntry> {
  const h: Record<string, LevelEntry> = {};
  for (let l = 2; l <= level; l++) {
    h[String(l)] = {
      health: { method: 'average', value: 5 },
      asi: null,
      subclassId: null,
      tale: null,
      choices: {},
      ...picks[l],
    };
  }
  return h;
}

const wizardPicks: Record<number, Partial<LevelEntry>> = {
  3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Conjuration'] } },
  4: { asi: { kind: 'single', attribute: 'intelligence' } },
  5: { choices: { 'school-focus': ['Destruction'] } },
  8: { asi: { kind: 'pair', attributes: ['intelligence', 'willpower'] } },
  13: { choices: { 'school-focus-2': ['Destruction'] } },
  17: { choices: { 'spell-mastery': ['firebite', 'fireball'] } },
};

const scores: AttributeScores = {
  strength: 12,
  intelligence: 29,
  willpower: 30,
  agility: 12,
  speed: 12,
  endurance: 12,
  personality: 12,
  luck: 12,
};
const name = (id: string) => id[0].toUpperCase() + id.slice(1);

describe('levelState: everything comes from the level history', () => {
  it('a level 17 Wizard: specialty, ASIs, devoted schools, School Focus, Spell Mastery', () => {
    const s = levelState(mage, history(17, wizardPicks), 17);
    expect(s.subclass?.id).toBe('wizard');
    expect(s.improvements).toEqual([
      { level: 4, kind: 'single', attribute: 'intelligence' },
      { level: 8, kind: 'pair', attributes: ['intelligence', 'willpower'] },
    ]);
    expect(s.healthRolls).toHaveLength(16);
    expect(s.devotedSchools).toEqual(['Destruction', 'Conjuration']);
    expect(s.featureExpertise).toEqual([
      { value: 'destruction', source: 'Arcane Devotion (Wizard)' },
      { value: 'conjuration', source: 'Arcane Devotion (Wizard)' },
    ]);
    // School Focus (2) on the same school raises it to +2.
    expect(s.schoolFocus).toEqual({ Destruction: 2 });
    expect(s.spellMastery).toEqual(['firebite', 'fireball']);
    expect(s.magickaPerLevel).toBe(2);
  });

  it('reading the same history at a lower level drops what came later', () => {
    const s = levelState(mage, history(17, wizardPicks), 4);
    expect(s.improvements).toHaveLength(1);
    expect(s.schoolFocus).toEqual({});
    expect(s.spellMastery).toEqual([]);
    expect(s.healthRolls).toHaveLength(3);
    const two = levelState(mage, history(17, wizardPicks), 2);
    expect(two.subclass).toBeNull();
    expect(two.devotedSchools).toEqual([]);
    expect(two.magickaPerLevel).toBe(0);
  });

  it('features: class features, then the specialty from 3, in level order', () => {
    const s = levelState(mage, history(6, wizardPicks), 6);
    expect(s.features.map((g) => `${g.level} ${g.feature.name}`)).toEqual([
      '1 Spellcasting',
      '1 Efficient Casting',
      '2 Meditation',
      '3 Arcane Devotion',
      '5 School Focus',
      '6 Overcharge',
    ]);
  });

  it('Tongue: shouts from the picks, Call of Valor at 17, words of power at 3, 9, 14', () => {
    const picks = {
      3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
      6: { choices: { 'tongue-war-cry': ['frost-breath'] } },
      9: { choices: { 'tongue-two-words': ['storm-call'] } },
    };
    expect(levelState(barbarian, history(8, picks), 8)).toMatchObject({
      shouts: ['fire-breath', 'cyclone', 'frost-breath'],
      shoutWords: 1,
    });
    expect(levelState(barbarian, history(9, picks), 9).shoutWords).toBe(2);
    const at17 = levelState(barbarian, history(17, picks), 17);
    expect(at17.shouts).toContain('call-of-valor');
    expect(at17.shoutWords).toBe(3);
    expect(levelState(barbarian, history(2), 2).shoutWords).toBe(0);
  });

  it('Bard: tales from the tale levels, Learned schools and expertise', () => {
    const picks = {
      3: { tale: 'Loremaster' },
      6: { tale: "Trader's Eye" },
      10: {
        choices: { 'learned-expertise': ['speechcraft', 'lore'], 'learned-school': ['Alteration'] },
      },
      15: { choices: { 'learned-2-school': ['Mysticism'] } },
    };
    const s = levelState(bard, history(15, picks), 15);
    expect(s.tales.map((t) => t.name)).toEqual(['Loremaster', "Trader's Eye"]);
    expect(s.learnedSchools).toEqual(['Alteration', 'Mysticism']);
    expect(s.featureExpertise.map((e) => e.value)).toEqual(['speechcraft', 'lore']);
    expect(s.features.some((g) => g.kind === 'tale' && g.feature.name === 'Loremaster')).toBe(true);
    expect(levelState(bard, history(15, picks), 9).learnedSchools).toEqual([]);
  });
});

describe('levelSlots: the choices each level needs', () => {
  const kinds = (c: ReturnType<typeof cls>, level: number, h = history(level)) =>
    levelSlots(c, h, level).map((s) => (s.kind === 'feature' ? s.choice.id : s.kind));

  it('every level rolls health; 3 picks the specialty, ASI levels the ASI', () => {
    expect(kinds(cls('warrior'), 2)).toEqual(['health']);
    expect(kinds(cls('warrior'), 3)).toEqual(['health', 'subclass']);
    for (const l of [4, 8, 12, 16, 20]) expect(kinds(cls('warrior'), l)).toEqual(['health', 'asi']);
    expect([4, 8, 12, 16, 20].every(isAsiLevel)).toBe(true);
  });

  it('the Bard picks a tale at 3, 6, 9, 11, 14, 17 and 19 instead of a specialty', () => {
    for (const l of [3, 6, 9, 11, 14, 17, 19]) expect(kinds(bard, l)).toContain('tale');
    expect(kinds(bard, 3)).not.toContain('subclass');
    expect(kinds(bard, 10)).toEqual(['health', 'learned-expertise', 'learned-school']);
    expect(kinds(bard, 15)).toEqual(['health', 'learned-2-school']);
  });

  it('a specialty feature with a choice appears once the specialty is picked', () => {
    expect(kinds(mage, 3)).toEqual(['health', 'subclass']);
    expect(kinds(mage, 3, history(3, wizardPicks))).toEqual([
      'health',
      'subclass',
      'arcane-devotion',
    ]);
    expect(kinds(mage, 5)).toEqual(['health', 'school-focus']);
    expect(kinds(cls('thief'), 10)).toEqual(['health', 'fences-eye']);
  });

  it('featuresAt lists only that level', () => {
    expect(featuresAt(mage, history(5), 5).map((g) => g.feature.name)).toEqual(['School Focus']);
  });
});

describe('choice options and problems', () => {
  const ctx = (over: Partial<ChoiceContext> = {}): ChoiceContext => ({
    cls: mage,
    proficientSkills: new Set(['lore', 'long-blade', 'alchemy', 'destruction']),
    expertiseSkills: new Set(['alchemy']),
    proficientSchools: mage.magicSchools,
    allSchools: (spellsJson as SpellsData).schools.map((s) => s.name),
    learnedSchools: [],
    devotedSchools: [],
    schoolFocus: {},
    knownSpells: [],
    shouts: data.shouts,
    knownShouts: [],
    skillName: name,
    ...over,
  });
  const choice = <K extends FeatureChoice['kind']>(id: string) =>
    data.classes
      .flatMap((c) => [...c.features, ...c.subclasses.flatMap((s) => s.features)])
      .flatMap((f) => f.choices ?? [])
      .find((c) => c.id === id) as Extract<FeatureChoice, { kind: K }>;

  it("Fence's Eye: proficient skills without expertise, never weapon skills", () => {
    const options = choiceOptions(choice('fences-eye'), ctx());
    expect(options.map((o) => o.id)).toEqual(['destruction', 'lore']);
    expect(choiceProblem(choice('fences-eye'), ['lore'], options, "Fence's Eye")).toBe(
      "Fence's Eye: pick 2 skills",
    );
    expect(
      choiceProblem(choice('fences-eye'), ['lore', 'destruction'], options, "Fence's Eye"),
    ).toBeNull();
    expect(choiceProblem(choice('fences-eye'), ['lore', 'lore'], options, "Fence's Eye")).toBe(
      "Fence's Eye: pick 2 skills",
    );
  });

  it('Cover Identity: Speechcraft or Mercantile', () => {
    const options = choiceOptions(choice('cover-identity'), ctx());
    expect(options.map((o) => o.id)).toEqual(['mercantile', 'speechcraft']);
  });

  it('Learned: a school the Bard is not proficient in, not one already learned', () => {
    const c = ctx({ cls: bard, proficientSchools: ['Illusion'], learnedSchools: ['Alteration'] });
    const ids = choiceOptions(choice('learned-2-school'), c).map((o) => o.id);
    expect(ids).not.toContain('Illusion');
    expect(ids).not.toContain('Alteration');
    expect(ids).toContain('Destruction');
  });

  it('School Focus: the class schools, and raising an earlier pick', () => {
    const options = choiceOptions(
      choice('school-focus-2'),
      ctx({ schoolFocus: { Destruction: 1 } }),
    );
    expect(options).toHaveLength(6);
    expect(options.find((o) => o.id === 'Destruction')!.note).toBe('Raise to +2');
  });

  it('Spell Mastery: known Apprentice and Journeyman spells of the devoted schools', () => {
    const known = spells.filter((s) => ['Destruction', 'Illusion'].includes(s.school));
    const c = ctx({ knownSpells: known, devotedSchools: ['Destruction' as SpellSchool] });
    const options = choiceOptions(choice('spell-mastery'), c);
    expect(new Set(options.map((o) => o.group))).toEqual(new Set(['Apprentice', 'Journeyman']));
    expect(options.every((o) => spells.find((s) => s.id === o.id)!.school === 'Destruction')).toBe(
      true,
    );
    // Only spells already known.
    const few = choiceOptions(choice('spell-mastery'), { ...c, knownSpells: known.slice(0, 5) });
    expect(few.every((o) => known.slice(0, 5).some((s) => s.id === o.id))).toBe(true);
    expect(choiceOptions(choice('spell-mastery'), { ...c, knownSpells: [] })).toEqual([]);
    const apprentice = options.find((o) => o.group === 'Apprentice')!.id;
    const journeyman = options.find((o) => o.group === 'Journeyman')!.id;
    const mastery = choice('spell-mastery');
    expect(choiceProblem(mastery, [apprentice, journeyman], options, 'Spell Mastery')).toBeNull();
    expect(choiceProblem(mastery, [apprentice], options, 'Spell Mastery')).toBe(
      'Spell Mastery: pick one Apprentice and one Journeyman spell',
    );
    expect(choiceProblem(mastery, [], [], 'Spell Mastery')).toMatch(/Learn them on the Spellbook/);
  });

  it("Shouts: the Tongue list plus 'Both', without granted or known ones", () => {
    const ids = choiceOptions(
      choice('tongue-war-cry'),
      ctx({ cls: barbarian, knownShouts: ['cyclone'] }),
    ).map((o) => o.id);
    expect(ids).toContain('fire-breath');
    expect(ids).toContain('unrelenting-force');
    expect(ids).not.toContain('cyclone');
    expect(ids).not.toContain('call-of-valor');
    expect(ids).not.toContain('ice-form'); // Graybeard only
  });
});

describe('health per level', () => {
  it('needs a roll, a typed roll from 1 to the die maximum, or the exact average', () => {
    expect(healthProblem(null, 'd10')).toMatch(/Roll your hit die/);
    expect(healthProblem({ method: 'manual', value: 0 }, 'd10')).toMatch(/1 to 10/);
    expect(healthProblem({ method: 'manual', value: 11 }, 'd10')).toMatch(/1 to 10/);
    expect(healthProblem({ method: 'manual', value: Number.NaN }, 'd10')).toMatch(/1 to 10/);
    expect(healthProblem({ method: 'manual', value: 10 }, 'd10')).toBeNull();
    expect(healthProblem({ method: 'rolled', value: 3 }, 'd8')).toBeNull();
    // Averages: d12 = 7, d10 = 6, d8 = 5.
    expect(healthProblem({ method: 'average', value: 7 }, 'd12')).toBeNull();
    expect(healthProblem({ method: 'average', value: 6 }, 'd10')).toBeNull();
    expect(healthProblem({ method: 'average', value: 5 }, 'd8')).toBeNull();
    expect(healthProblem({ method: 'average', value: 7 }, 'd10')).not.toBeNull();
  });

  it('adds the roll + Endurance mod, at least 1 per level', () => {
    expect(levelHealth(6, 2)).toBe(8);
    expect(levelHealth(1, -3)).toBe(1);
    // d8 Mage, End +1, Str 0: 8 + 1, then 5 + 1 and 1 - ... = at least 1 each.
    expect(maxHealth('d8', [1, 1, 1], 0, [5, 2])).toBe(9 + 6 + 3);
    expect(maxHealth('d8', [-2, -2, -2], 0, [1, 1])).toBe(6 + 1 + 1);
  });
});

describe('Attribute Score Improvement', () => {
  it('+2 to one or +1 to two different, never above 30', () => {
    expect(asiProblem(null, scores, name)).toMatch(/pick \+2 to one/);
    expect(asiProblem({ kind: 'single', attribute: 'strength' }, scores, name)).toBeNull();
    expect(asiProblem({ kind: 'single', attribute: 'intelligence' }, scores, name)).toBe(
      "Attribute Score Improvement: Intelligence is 29, and scores can't go above 30",
    );
    expect(
      asiProblem({ kind: 'pair', attributes: ['intelligence', 'strength'] }, scores, name),
    ).toBeNull();
    expect(
      asiProblem({ kind: 'pair', attributes: ['willpower', 'strength'] }, scores, name),
    ).toMatch(/Willpower is 30/);
    expect(asiProblem({ kind: 'pair', attributes: ['luck', 'luck'] }, scores, name)).toMatch(
      /two different/,
    );
  });

  it('describes the improvement', () => {
    expect(asiText({ kind: 'single', attribute: 'intelligence' }, name)).toBe('Intelligence +2');
    expect(asiText({ kind: 'pair', attributes: ['strength', 'agility'] }, name)).toBe(
      'Strength +1, Agility +1',
    );
  });
});

describe('history changes', () => {
  it('levelling down moves the removed levels to the remembered store', () => {
    const h = history(8, wizardPicks);
    const down = historyAfterLevelDown(h, {}, 3);
    expect(Object.keys(down.levelHistory)).toEqual(['2', '3']);
    expect(Object.keys(down.rememberedLevels).sort((a, b) => +a - +b)).toEqual([
      '4',
      '5',
      '6',
      '7',
      '8',
    ]);
    expect(down.rememberedLevels['4'].asi).toEqual({ kind: 'single', attribute: 'intelligence' });
  });

  it('levelling up takes the new levels out of the remembered store', () => {
    const down = historyAfterLevelDown(history(8, wizardPicks), {}, 3);
    const entries = { '4': down.rememberedLevels['4'], '5': down.rememberedLevels['5'] };
    const up = historyAfterLevelUp(down.levelHistory, down.rememberedLevels, entries);
    expect(Object.keys(up.levelHistory)).toEqual(['2', '3', '4', '5']);
    expect(Object.keys(up.rememberedLevels).sort()).toEqual(['6', '7', '8']);
  });

  it('a second level down replaces older remembered entries of the same level', () => {
    const first = historyAfterLevelDown(history(5), {}, 3);
    const changed = { ...history(5), '5': { ...history(5)['5'], choices: { x: ['y'] } } };
    const second = historyAfterLevelDown(changed, first.rememberedLevels, 3);
    expect(second.rememberedLevels['5'].choices).toEqual({ x: ['y'] });
  });
});
