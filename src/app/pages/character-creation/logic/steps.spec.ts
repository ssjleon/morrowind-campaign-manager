import { CREATION_STEPS, CreationChoices, CreationStep } from '../../../models';
import { emptyChoices } from './creation-data';
import { canVisit, isStepValid, nextStep, previousStep, stepProblems, withStep } from './steps';
import { completeChoices, testData } from './testing';

const problems = (step: CreationStep, overrides: Partial<CreationChoices> = {}) =>
  stepProblems(step, completeChoices(overrides), testData);

describe('stepProblems', () => {
  it('finds nothing missing in a complete character', () => {
    for (const step of CREATION_STEPS) expect(problems(step)).toEqual([]);
  });

  describe('race', () => {
    it('needs a race and a sex', () => {
      expect(stepProblems('race', emptyChoices(), testData)).toEqual([
        'Choose a race.',
        'Choose male or female.',
      ]);
      expect(problems('race', { sex: null })).toEqual(['Choose male or female.']);
    });

    it('rejects an unknown race id', () => {
      expect(problems('race', { raceId: 'dwemer' })).toEqual(['Choose a race.']);
    });
  });

  describe('class', () => {
    it('needs a class', () => {
      expect(problems('class', { classId: null })).toEqual(['Choose a class.']);
    });

    it('needs a Fighting Style for the Warrior and the Archer', () => {
      expect(problems('class', { classId: 'warrior' })).toEqual(['Choose a Fighting Style.']);
      expect(problems('class', { classId: 'archer', fightingStyle: 'Duelist' })).toEqual([
        'Choose a Fighting Style.', // Duelist is a Warrior style
      ]);
      expect(problems('class', { classId: 'archer', fightingStyle: 'Skirmisher' })).toEqual([]);
    });
  });

  describe('birthsign', () => {
    it('needs a birthsign', () => {
      expect(problems('birthsign', { birthsignId: null })).toEqual(['Choose a birthsign.']);
    });

    it('needs a valid Warwyrd roll for The Warrior', () => {
      const warrior = { birthsignId: 'the-warrior' };
      const message = ['Roll your Warwyrd, type your own roll (1-4) or take the average.'];
      expect(problems('birthsign', warrior)).toEqual(message);
      expect(
        problems('birthsign', { ...warrior, birthsignRoll: { method: 'manual', value: 5 } }),
      ).toEqual(['Your Warwyrd roll must be a whole number from 1 to 4.']);
      expect(
        problems('birthsign', { ...warrior, birthsignRoll: { method: 'manual', value: 2.5 } }),
      ).toEqual(['Your Warwyrd roll must be a whole number from 1 to 4.']);
      expect(
        problems('birthsign', { ...warrior, birthsignRoll: { method: 'manual', value: null } }),
      ).toEqual(['Type your Warwyrd roll (1-4).']);
      expect(
        problems('birthsign', { ...warrior, birthsignRoll: { method: 'average', value: 2 } }),
      ).toEqual(message);
      for (const roll of [
        { method: 'rolled', value: 4 },
        { method: 'manual', value: 1 },
        { method: 'average', value: 3 },
      ] as const) {
        expect(problems('birthsign', { ...warrior, birthsignRoll: roll })).toEqual([]);
      }
    });
  });

  describe('attributes', () => {
    it('needs all eight', () => {
      expect(problems('attributes', { baseAttributes: {} })).toEqual([
        'Give a score to 8 more attributes.',
      ]);
    });
  });

  describe('skills', () => {
    it('needs exactly N skills from the class options', () => {
      expect(problems('skills', { chosenSkillProficiencies: ['lore'] })).toEqual([
        'Choose 1 more skill.',
      ]);
      expect(problems('skills', { chosenSkillProficiencies: [] })).toEqual([
        'Choose 2 more skills.',
      ]);
      expect(
        problems('skills', { chosenSkillProficiencies: ['lore', 'insight', 'medicine'] }),
      ).toEqual(['Choose only 2 skills.']);
    });

    it('rejects skills that are not options (or are fixed)', () => {
      expect(problems('skills', { chosenSkillProficiencies: ['lore', 'enchant'] })).toEqual([
        'Some chosen skills are not options for this class.',
      ]);
    });

    it('needs a class first', () => {
      expect(problems('skills', { classId: null })).toEqual(['Choose a class first.']);
    });

    it('needs two proficient skills for Thief Expertise', () => {
      const thief = {
        classId: 'thief',
        chosenSkillProficiencies: ['acrobatics', 'mercantile', 'insight'],
      };
      expect(problems('skills', thief)).toEqual(['Choose 2 skills for Expertise.']);
      expect(problems('skills', { ...thief, expertiseSkillIds: ['sneak', 'lore'] })).toEqual([
        'Expertise can only go to skills you are proficient in.',
      ]);
      // A fixed skill and a chosen one both count as proficient.
      expect(problems('skills', { ...thief, expertiseSkillIds: ['sneak', 'insight'] })).toEqual([]);
    });
  });

  describe('spells', () => {
    it('is always valid (starting spells are automatic, or there are none)', () => {
      expect(stepProblems('spells', emptyChoices(), testData)).toEqual([]);
    });
  });

  describe('review', () => {
    it('needs a name, only here', () => {
      expect(problems('review', { name: '   ' })).toEqual(['Give your character a name.']);
      expect(problems('race', { name: '' })).toEqual([]);
    });

    it('limits the name to 60 characters', () => {
      expect(problems('review', { name: 'x'.repeat(61) })).toEqual([
        'Keep the name to 60 characters.',
      ]);
    });

    it('lists the earlier steps that are not finished', () => {
      expect(problems('review', { classId: null })).toEqual([
        'Finish the Class step.',
        'Finish the Skills step.',
      ]);
    });
  });
});

describe('canVisit', () => {
  it('allows reached steps when all steps before them are valid', () => {
    const choices = completeChoices({ currentStep: 'skills', furthestStep: 'spells' });
    expect(canVisit('race', choices, testData)).toBe(true);
    expect(canVisit('spells', choices, testData)).toBe(true);
  });

  it('never allows steps beyond the furthest reached', () => {
    const choices = completeChoices({ currentStep: 'skills', furthestStep: 'skills' });
    expect(canVisit('spells', choices, testData)).toBe(false);
    expect(canVisit('review', choices, testData)).toBe(false);
  });

  it('blocks steps after one that became invalid', () => {
    const choices = completeChoices({ currentStep: 'race', classId: null });
    expect(canVisit('class', choices, testData)).toBe(true);
    expect(canVisit('birthsign', choices, testData)).toBe(false);
  });

  it('always allows the current step', () => {
    expect(canVisit('race', emptyChoices(), testData)).toBe(true);
  });
});

describe('step navigation', () => {
  it('goes forward and back in book order', () => {
    expect(nextStep('race')).toBe('class');
    expect(nextStep('review')).toBeNull();
    expect(previousStep('race')).toBeNull();
    expect(previousStep('spells')).toBe('skills');
  });

  it('raises furthestStep only when going further', () => {
    const choices = completeChoices({ currentStep: 'attributes', furthestStep: 'attributes' });
    expect(withStep(choices, 'skills')).toEqual({ currentStep: 'skills', furthestStep: 'skills' });
    expect(withStep(choices, 'race')).toEqual({ currentStep: 'race', furthestStep: 'attributes' });
  });
});

describe('isStepValid', () => {
  it('matches stepProblems', () => {
    expect(isStepValid('race', emptyChoices(), testData)).toBe(false);
    expect(isStepValid('race', completeChoices(), testData)).toBe(true);
  });
});
