import { assignPooled, setManual } from './attribute-pool';
import { emptyChoices } from './creation-data';
import { applyChange } from './invalidation';
import { completeChoices, testData, testPool } from './testing';

describe('applyChange', () => {
  describe('class', () => {
    it('clears chosen skills, Fighting Style and Expertise, and says what was lost', () => {
      const choices = completeChoices({
        classId: 'thief',
        chosenSkillProficiencies: ['acrobatics', 'mercantile', 'insight'],
        expertiseSkillIds: ['sneak', 'insight'],
      });
      const result = applyChange(choices, { kind: 'class', classId: 'warrior' }, testData);
      expect(result.patch).toEqual({
        classId: 'warrior',
        chosenSkillProficiencies: [],
        fightingStyle: null,
        expertiseSkillIds: [],
      });
      expect(result.lost).toEqual([
        'Your chosen skills (Acrobatics, Mercantile, Insight)',
        'Your Expertise (Sneak, Insight)',
      ]);
    });

    it('mentions the Fighting Style', () => {
      const choices = completeChoices({
        classId: 'warrior',
        fightingStyle: 'Duelist',
        chosenSkillProficiencies: [],
      });
      expect(applyChange(choices, { kind: 'class', classId: 'mage' }, testData).lost).toEqual([
        'Your Fighting Style (Duelist)',
      ]);
    });

    it('asks nothing on the first pick, or when the class has no later choices yet', () => {
      expect(
        applyChange(emptyChoices(), { kind: 'class', classId: 'mage' }, testData).lost,
      ).toEqual([]);
      const noSkills = completeChoices({ chosenSkillProficiencies: [] });
      expect(applyChange(noSkills, { kind: 'class', classId: 'bard' }, testData).lost).toEqual([]);
    });

    it('does nothing when the same class is picked again', () => {
      expect(applyChange(completeChoices(), { kind: 'class', classId: 'mage' }, testData)).toEqual({
        patch: {},
        lost: [],
      });
    });

    it('keeps everything that does not depend on the class', () => {
      const result = applyChange(completeChoices(), { kind: 'class', classId: 'bard' }, testData);
      expect(Object.keys(result.patch).sort()).toEqual([
        'chosenSkillProficiencies',
        'classId',
        'expertiseSkillIds',
        'fightingStyle',
      ]);
    });
  });

  describe('birthsign', () => {
    const warrior = completeChoices({
      birthsignId: 'the-warrior',
      birthsignRoll: { method: 'rolled', value: 3 },
      warwyrdDice: [1, 3, 2],
    });

    it('leaving The Warrior removes its roll, after asking', () => {
      const result = applyChange(warrior, { kind: 'birthsign', birthsignId: 'the-lady' }, testData);
      expect(result.patch).toEqual({
        birthsignId: 'the-lady',
        birthsignRoll: null,
        warwyrdDice: null,
      });
      expect(result.lost).toEqual(['Your Warwyrd roll (3)']);
    });

    it('switching to The Warrior stores the new dice as a rolled roll', () => {
      const result = applyChange(
        completeChoices(),
        { kind: 'birthsign', birthsignId: 'the-warrior', warwyrdDice: [2, 4, 1] },
        testData,
      );
      expect(result.patch).toEqual({
        birthsignId: 'the-warrior',
        warwyrdDice: [2, 4, 1],
        birthsignRoll: { method: 'rolled', value: 4 },
      });
      expect(result.lost).toEqual([]);
    });

    it('changing between other signs clears nothing', () => {
      const result = applyChange(
        completeChoices(),
        { kind: 'birthsign', birthsignId: 'the-lord' },
        testData,
      );
      expect(result.lost).toEqual([]);
    });
  });

  describe('skillOff', () => {
    const thief = completeChoices({
      classId: 'thief',
      chosenSkillProficiencies: ['acrobatics', 'mercantile', 'insight'],
      expertiseSkillIds: ['sneak', 'insight'],
    });

    it('unticking a skill with Expertise clears that Expertise, after asking', () => {
      const result = applyChange(thief, { kind: 'skillOff', skillId: 'insight' }, testData);
      expect(result.patch).toEqual({
        chosenSkillProficiencies: ['acrobatics', 'mercantile'],
        expertiseSkillIds: ['sneak'],
      });
      expect(result.lost).toEqual(['Your Expertise in Insight']);
    });

    it('unticking any other skill clears nothing else', () => {
      const result = applyChange(thief, { kind: 'skillOff', skillId: 'mercantile' }, testData);
      expect(result.patch).toEqual({ chosenSkillProficiencies: ['acrobatics', 'insight'] });
      expect(result.lost).toEqual([]);
    });
  });

  describe('reroll', () => {
    it('clears rolled scores and keeps typed ones', () => {
      const pool = testPool();
      const scores = setManual(assignPooled({}, pool, 'strength', 0), 'luck', 16);
      const choices = completeChoices({ attributePool: pool, baseAttributes: scores });
      const newPool = testPool().reverse();
      const result = applyChange(choices, { kind: 'reroll', pool: newPool }, testData);
      expect(result.patch).toEqual({
        attributePool: newPool,
        baseAttributes: { luck: { method: 'manual', value: 16 } },
      });
      expect(result.lost).toEqual(['The 1 rolled score you assigned (typed scores stay)']);
    });

    it('asks nothing when no rolled score was assigned', () => {
      const choices = completeChoices({ attributePool: testPool() });
      expect(applyChange(choices, { kind: 'reroll', pool: testPool() }, testData).lost).toEqual([]);
    });
  });
});
