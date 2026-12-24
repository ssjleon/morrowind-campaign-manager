import { Character, LevelEntry } from '../../../models';
import { levelHealth } from '../../../rules/max-health';
import { deriveSheet } from './derive';
import {
  DraftEntry,
  finalEntries,
  isRemembered,
  levelChangeLabel,
  levelDownPlan,
  levelDownResult,
  LevelInput,
  levelPage,
  levelTargets,
  levelUpResult,
  levelUpSummary,
  startDrafts,
} from './level-wizard';
import { historyTo, sheetData, stateOf, testCharacter, testOf, testWarrior } from './testing';

function inputOf(character: Character, state = stateOf(character)): LevelInput {
  return { character, state, items: [], data: sheetData };
}

/** Drafts with average d8 health (5) and the given picks by level. */
function drafts(
  from: number,
  to: number,
  picks: Record<number, Partial<DraftEntry>> = {},
  health = 5,
): DraftEntry[] {
  const list: DraftEntry[] = [];
  for (let l = from + 1; l <= to; l++) {
    list.push({
      health: { method: 'average', value: health },
      asi: null,
      subclassId: null,
      tale: null,
      choices: {},
      ...picks[l],
    });
  }
  return list;
}

const view = (c: Character) => deriveSheet(c, stateOf(c), [], sheetData);

describe('the first page', () => {
  it('offers every level 1-20 but the current one', () => {
    expect(levelTargets(5)).toHaveLength(19);
    expect(levelTargets(5)).not.toContain(5);
    expect(levelTargets(1)[0]).toBe(2);
  });

  it('labels the change', () => {
    expect(levelChangeLabel(5, 8)).toBe('Level up to 8');
    expect(levelChangeLabel(5, 3)).toBe('Level down to 3');
  });
});

describe('Tongue and Graybeard: Nord only', () => {
  const ONLY_NORDS = 'Only Nords can choose this';
  const entry = (subclassId: string | null) => ({
    health: { method: 'manual' as const, value: 6 },
    asi: null,
    subclassId,
    tale: null,
    choices: {},
  });
  const shouts = { 'tongue-thuum': ['fire-breath', 'storm-call'] };

  it.each([
    ['barbarian', 'tongue', 'Tongue'],
    ['monk', 'graybeard', 'Graybeard'],
  ])('%s: %s is refused for a High Elf, not for a Nord', (classId, id, name) => {
    const page = (raceId: string) =>
      levelPage(inputOf(testOf(classId, raceId, 2)), [entry(id)], 0).subclass!;
    expect(page('high-elf').blocked).toEqual({ [id]: ONLY_NORDS });
    expect(page('high-elf').problem).toBe(`${name}: ${ONLY_NORDS}`);
    expect(page('nord').blocked).toEqual({});
    expect(page('nord').problem).toBeNull();
  });

  it('levelUpResult refuses it too, whatever the dialog sent', () => {
    const elf = testOf('barbarian', 'high-elf', 2);
    const result = levelUpResult(inputOf(elf), [{ ...entry('tongue'), choices: shouts }]);
    expect(result).toEqual({ problem: `Level 3: Tongue: ${ONLY_NORDS}` });
  });

  it('a remembered Tongue is only filled in again for a Nord', () => {
    const remembered = (raceId: string) =>
      startDrafts(
        {
          character: testOf(
            'barbarian',
            raceId,
            2,
            {},
            {
              rememberedLevels: { '3': { ...entry('tongue'), choices: shouts } },
            },
          ),
          data: sheetData,
        },
        3,
      )[0].subclassId;
    expect(remembered('nord')).toBe('tongue');
    expect(remembered('high-elf')).toBeNull();
  });

  it('a non-Nord who already has it keeps it, levels on, and gets a notice', () => {
    const make = (raceId: string) =>
      testOf('barbarian', raceId, 3, { 3: { subclassId: 'tongue', choices: shouts } });
    const elf = make('high-elf');
    expect(view(elf).shouts).toHaveLength(2);
    expect(view(elf).subclassNotice).toBe(
      'Only Nords can be a Tongue. Yours keeps working; level down to 2 and up again to pick another specialty.',
    );
    expect(view(make('nord')).subclassNotice).toBeNull();
    const asi = { kind: 'single' as const, attribute: 'luck' as const };
    expect(levelUpResult(inputOf(elf), [{ ...entry(null), asi }])).toMatchObject({ level: 4 });
  });
});

describe('levelling up, page by page', () => {
  const mage = testCharacter();

  it('one page per level, in order, numbered for the progress line', () => {
    const list = drafts(1, 4);
    const pages = list.map((_, i) => levelPage(inputOf(mage), list, i));
    expect(pages.map((p) => [p.level, p.step, p.steps])).toEqual([
      [2, 1, 3],
      [3, 2, 3],
      [4, 3, 3],
    ]);
  });

  it('Next is disabled until the health roll is made, with the reason', () => {
    const list = startDrafts({ character: mage, data: sheetData }, 2);
    expect(list).toEqual([{ health: null, asi: null, subclassId: null, tale: null, choices: {} }]);
    expect(levelPage(inputOf(mage), list, 0).problems).toEqual([
      'Roll your hit die, type your own roll, or take the average',
    ]);
    list[0].health = { method: 'manual', value: 9 };
    expect(levelPage(inputOf(mage), list, 0).problems).toEqual([
      'Your roll must be a whole number from 1 to 8',
    ]);
    list[0].health = { method: 'manual', value: 8 };
    const page = levelPage(inputOf(mage), list, 0);
    expect(page.problems).toEqual([]);
    expect(page.health.total).toBe(levelHealth(8, view(mage).mods.endurance));
  });

  it('shows what the level gives: features, proficiency, spell levels, the hit die', () => {
    const list = drafts(1, 5, {
      3: { subclassId: 'battlemage' },
      4: { asi: { kind: 'single', attribute: 'intelligence' } },
    });
    const three = levelPage(inputOf(mage), list, 1);
    expect(three.gains.features.map((g) => g.feature.name)).toEqual(['War Wizard']);
    expect(three.gains.spellLevels).toEqual([
      'Apprentice spells: Alteration, Conjuration, Destruction, Illusion, Mysticism, Restoration',
    ]);
    const five = levelPage(inputOf(mage), list, 3);
    expect(five.gains.proficiency).toEqual({ before: 2, after: 3 });
    expect(five.gains.features.map((g) => g.feature.name)).toEqual(['School Focus']);
    expect(five.problems).toEqual(['School Focus: pick 1 school']);
  });

  it('level 3 asks for the specialty, then its feature choices', () => {
    const list = drafts(1, 3);
    expect(levelPage(inputOf(mage), list, 1).problems).toEqual(['Choose a specialty']);
    list[1].subclassId = 'wizard';
    expect(levelPage(inputOf(mage), list, 1).problems).toEqual(['Arcane Devotion: pick 2 schools']);
    list[1].choices = { 'arcane-devotion': ['Destruction', 'Illusion'] };
    expect(levelPage(inputOf(mage), list, 1).problems).toEqual([]);
  });

  it('an Endurance ASI raises the health of its own level and later ones, not earlier', () => {
    const asi = { kind: 'single' as const, attribute: 'endurance' as const };
    const list = drafts(1, 4, { 3: { subclassId: 'healer' }, 4: { asi } });
    const pages = list.map((_, i) => levelPage(inputOf(mage), list, i));
    const end = view(mage).mods.endurance;
    // Levels 2 and 3 use the level 1 mod; level 4 the mod after +2 Endurance.
    expect(pages.map((p) => p.health.endMod)).toEqual([end, end, end + 1]);
    const summary = levelUpResult(inputOf(mage), list);
    if ('problem' in summary) throw new Error(summary.problem);
    const after = view({ ...mage, level: 4, levelHistory: summary.levelHistory });
    expect(after.healthByLevel.slice(1)).toEqual(pages.map((p) => p.health.total));
  });

  it('an ASI never takes a score above 30', () => {
    const strong = testCharacter(
      {},
      { level: 3, levelHistory: historyTo(3, { 3: { subclassId: 'healer' } }) },
    );
    const normal = view(strong).attributes.find((a) => a.id === 'intelligence')!.normal;
    const list = drafts(3, 4, { 4: { asi: { kind: 'single', attribute: 'intelligence' } } });
    expect(levelPage(inputOf(strong), list, 0).asi!.scores.intelligence).toBe(normal);
    const maxed = {
      ...strong,
      baseAttributes: {
        ...strong.baseAttributes,
        intelligence: { method: 'manual' as const, value: 18 },
      },
    };
    const score = view(maxed).attributes.find((a) => a.id === 'intelligence')!.normal;
    const page = levelPage(inputOf(maxed), list, 0);
    if (score + 2 > 30) expect(page.problems[0]).toMatch(/can't go above 30/);
    else expect(page.problems).toEqual([]);
  });

  it('the Bard picks tales it has not taken, from their level on', () => {
    const bard = testCharacter(
      { classId: 'bard', chosenSkillProficiencies: ['acrobatics', 'lore'] },
      { level: 3, levelHistory: historyTo(3, { 3: { tale: 'Loremaster' } }) },
    );
    const list = drafts(3, 6, {}, 6); // d10: average 6
    const six = levelPage(inputOf(bard), list, 2);
    expect(six.tale!.taken).toEqual(['Loremaster']);
    expect(six.tale!.options.map((t) => t.name)).not.toContain('Loremaster');
    expect(six.tale!.options.map((t) => t.name)).toContain("Trader's Eye");
    expect(six.tale!.options.map((t) => t.name)).not.toContain('Battle Hymn'); // level 9
    expect(six.problems).toEqual(['Choose a Bardic Tale']);
  });
});

describe('the magicka line on a level page', () => {
  const mage = testCharacter();
  const picks = {
    3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
    4: { asi: { kind: 'single' as const, attribute: 'intelligence' as const } },
  };

  it('half Int (rounded down) + Int mod, with the page ASI and Arcane Devotion', () => {
    const list = drafts(1, 4, picks);
    const int = view(mage).attributes.find((a) => a.id === 'intelligence')!.normal;
    const mod = (n: number) => Math.floor((n - 10) / 2);
    const [two, three, four] = list.map((_, i) => levelPage(inputOf(mage), list, i).magicka);
    expect(two).toEqual({
      intelligence: int,
      half: Math.floor(int / 2),
      intMod: mod(int),
      bonus: 0,
      total: Math.max(1, Math.floor(int / 2) + mod(int)),
    });
    // Arcane Devotion (2 × level) gained at 3: 6 at once, then 2 a level.
    expect(three.bonus).toBe(6);
    expect(three.total).toBe(two.total + 6);
    expect(four.bonus).toBe(2);
    expect(four.intelligence).toBe(int + 2);
    expect(four.total).toBe(Math.floor((int + 2) / 2) + mod(int + 2) + 2);
  });
});

describe('the summary and the level up', () => {
  const mage = testCharacter();
  const picks = {
    3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
    4: { asi: { kind: 'single' as const, attribute: 'intelligence' as const } },
  };

  it('before -> after: level, proficiency, Health, Magicka, attributes', () => {
    const before = view(mage);
    const summary = levelUpSummary(inputOf(mage), drafts(1, 4, picks));
    const row = (label: string) => summary.rows.find((r) => r.label === label)!;
    expect(row('Level')).toEqual({ label: 'Level', before: '1', after: '4' });
    expect(row('Proficiency bonus')).toEqual({
      label: 'Proficiency bonus',
      before: '+2',
      after: '+2',
    });
    expect(row('Hit dice').after).toBe('4');
    const int = before.attributes.find((a) => a.id === 'intelligence')!.normal;
    expect(row('Intelligence')).toEqual({
      label: 'Intelligence',
      before: String(int),
      after: String(int + 2),
    });
    const after = view({
      ...mage,
      level: 4,
      levelHistory: finalEntries(inputOf(mage), drafts(1, 4, picks)),
    });
    expect(row('Max Health').after).toBe(String(after.pools.health.max));
    expect(row('Max Magicka').after).toBe(String(after.pools.magicka.max));
    expect(summary.features).toContain('Level 3: Arcane Devotion (Wizard)');
    // Half Int + mod per level; Arcane Devotion 2 × level from 3 (+6, then +2); Int +2 at 4.
    const half = (n: number) => Math.floor(n / 2) + Math.floor((n - 10) / 2);
    expect(summary.magicka).toEqual([
      `Level 2: base magicka +${half(int)}`,
      `Level 3: base magicka +${half(int) + 6}`,
      `Level 4: base magicka +${half(int + 2) + 2}`,
    ]);
    expect(summary.choices).toEqual([
      'Level 3: Specialty: Wizard',
      'Level 3: Arcane Devotion: Destruction, Illusion',
      'Level 4: Attribute Score Improvement: Intelligence +2',
    ]);
  });

  it('saves the level, every entry, and raises current Health and Magicka by the gain', () => {
    const hurt = testCharacter(
      {},
      { resources: { health: 3, magicka: 4, fatigue: 2, hitDiceSpent: 1 } },
    );
    const before = view(hurt);
    const result = levelUpResult(inputOf(hurt), drafts(1, 4, picks));
    if ('problem' in result) throw new Error(result.problem);
    expect(result.level).toBe(4);
    expect(Object.keys(result.levelHistory)).toEqual(['2', '3', '4']);
    expect(result.levelHistory['3'].subclassId).toBe('wizard');
    const after = view({ ...hurt, level: 4, levelHistory: result.levelHistory });
    expect(result.state.resources).toEqual({
      health: 3 + after.pools.health.max - before.pools.health.max,
      magicka: 4 + after.pools.magicka.max - before.pools.magicka.max,
      fatigue: 2,
      hitDiceSpent: 1,
    });
    const gain = after.pools.health.max - before.pools.health.max;
    expect(result.log).toMatchObject({
      kind: 'level',
      text: `Fargoth the Bold reached level 4 (Health +${gain}, ASI: Intelligence +2, Specialty: Wizard)`,
    });
    expect(result.log.detail).toContain('Level 2: hit die 5 (average)');
  });

  it('a character at full resources stays full', () => {
    const result = levelUpResult(inputOf(mage), drafts(1, 2));
    expect('problem' in result ? null : result.state.resources).toBeNull();
  });

  it('refuses while a page has a problem', () => {
    const result = levelUpResult(inputOf(mage), drafts(1, 3));
    expect(result).toEqual({ problem: 'Level 3: Choose a specialty' });
  });

  it('keeps only the choices the level asks for (a remembered other specialty)', () => {
    const list = drafts(2, 3, {
      3: { subclassId: 'healer', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
    });
    const two = testCharacter({}, { level: 2, levelHistory: historyTo(2) });
    expect(finalEntries(inputOf(two), list)['3'].choices).toEqual({});
  });
});

describe('levelling down', () => {
  const picks: Record<number, Partial<LevelEntry>> = {
    3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
    4: { asi: { kind: 'single', attribute: 'intelligence' } },
    5: { choices: { 'school-focus': ['Destruction'] } },
  };
  const wizard = testCharacter(
    {},
    {
      level: 6,
      levelHistory: historyTo(6, picks),
      resources: { health: 40, magicka: 200, fatigue: 50, hitDiceSpent: 5 },
    },
  );

  it('lists what goes, level by level', () => {
    const plan = levelDownPlan(inputOf(wizard), 2);
    expect(plan.levels.map((l) => l.level)).toEqual([6, 5, 4, 3]);
    expect(plan.levels[0].features).toEqual(['Overcharge (Wizard)']);
    expect(plan.levels[1].choices).toEqual(['School Focus: Destruction']);
    expect(plan.levels[2].choices).toEqual(['Attribute Score Improvement: Intelligence +2']);
    expect(plan.levels[3].features).toEqual(['Arcane Devotion (Wizard)']);
    expect(plan.levels[3].choices).toEqual([
      'Specialty: Wizard',
      'Arcane Devotion: Destruction, Illusion',
    ]);
    expect(plan.rows.find((r) => r.label === 'Hit dice')).toMatchObject({
      before: '6',
      after: '2',
    });
  });

  it('clamps resources and hit dice, remembers the removed levels, and logs what was lost', () => {
    const result = levelDownResult(inputOf(wizard), 2);
    if ('problem' in result) throw new Error(result.problem);
    const after = view({ ...wizard, level: 2, levelHistory: result.levelHistory });
    expect(result.level).toBe(2);
    expect(Object.keys(result.levelHistory)).toEqual(['2']);
    expect(Object.keys(result.rememberedLevels).sort()).toEqual(['3', '4', '5', '6']);
    expect(result.state.resources).toEqual({
      health: Math.min(40, after.pools.health.max),
      magicka: Math.min(200, after.pools.magicka.max),
      fatigue: Math.min(50, after.pools.fatigue.max),
      hitDiceSpent: 2,
    });
    expect(result.log.text).toBe(
      'Fargoth the Bold went down to level 2 (lost: Overcharge, School Focus, Wizard, Arcane Devotion)',
    );
  });

  it('remembered picks fill the pages in again after going back up', () => {
    const down = levelDownResult(inputOf(wizard), 2);
    if ('problem' in down) throw new Error(down.problem);
    const lowered: Character = {
      ...wizard,
      level: down.level,
      levelHistory: down.levelHistory,
      rememberedLevels: down.rememberedLevels,
      resources: down.state.resources,
    };
    const again = startDrafts({ character: lowered, data: sheetData }, 5);
    expect(again[0]).toMatchObject({ subclassId: 'wizard', choices: picks[3].choices });
    expect(again[1].asi).toEqual({ kind: 'single', attribute: 'intelligence' });
    expect(again[2].choices).toEqual({ 'school-focus': ['Destruction'] });
    expect(isRemembered(lowered, 3)).toBe(true);
    // Up to 5: 3-5 go back into the history, 6 stays remembered.
    const up = levelUpResult(inputOf(lowered, stateOf(lowered)), again);
    if ('problem' in up) throw new Error(up.problem);
    expect(Object.keys(up.rememberedLevels)).toEqual(['6']);
    expect(up.levelHistory['5'].choices).toEqual({ 'school-focus': ['Destruction'] });
  });

  it('known spells above the new limit are marked and cannot be cast', () => {
    const journeyman = sheetData.spells.spells.find(
      (s) => s.school === 'Destruction' && s.levelRank === 3,
    )!;
    const knows = {
      ...wizard,
      knownSpells: [...wizard.knownSpells, { spellId: journeyman.id, source: 'added' as const }],
    };
    expect(view(knows).spells.find((s) => s.spell.id === journeyman.id)!.tooHigh).toBeNull();
    const plan = levelDownPlan(inputOf(knows), 5);
    expect(plan.spellsTooHigh).toEqual([journeyman.name]);
    const result = levelDownResult(inputOf(knows), 5);
    if ('problem' in result) throw new Error(result.problem);
    const lowered = view({ ...knows, level: 5, levelHistory: result.levelHistory });
    const row = lowered.spells.find((s) => s.spell.id === journeyman.id)!;
    expect(row.tooHigh).toMatch(/need class level 6/);
    expect(row.castProblem).toMatch(/^Too high for your level/);
  });

  it('a Warrior who loses the Crusader specialty loses its Willpower save and heavy-armor-free gear stays', () => {
    const crusader = testWarrior({
      level: 3,
      levelHistory: historyTo(3, { 3: { subclassId: 'crusader' } }),
    });
    expect(view(crusader).proficiencies.saves).toContain('willpower');
    const result = levelDownResult(inputOf(crusader), 2);
    if ('problem' in result) throw new Error(result.problem);
    const lowered = view({ ...crusader, level: 2, levelHistory: result.levelHistory });
    expect(lowered.proficiencies.saves).not.toContain('willpower');
    expect(lowered.subclass).toBeNull();
  });
});
