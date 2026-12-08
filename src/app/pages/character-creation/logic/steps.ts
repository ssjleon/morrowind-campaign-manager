import { CREATION_STEPS, CreationChoices, CreationStep } from '../../../models';
import { attributeProblems } from './attribute-pool';
import {
  attributeOrder,
  CreationData,
  findClass,
  finishedWarwyrd,
  WARRIOR_SIGN,
} from './creation-data';

/** Shown when the typed Warwyrd roll is not 1-4. */
export const WARWYRD_RANGE_MESSAGE = 'Your Warwyrd roll must be a whole number from 1 to 4.';

export const STEP_LABELS: Record<CreationStep, string> = {
  race: 'Race',
  class: 'Class',
  birthsign: 'Birthsign',
  attributes: 'Attributes',
  skills: 'Skills',
  spells: 'Spells',
  review: 'Review',
};

/** Longest character name, same as the display name limit and the Firestore rule. */
export const NAME_MAX_LENGTH = 60;

export function stepIndex(step: CreationStep): number {
  return CREATION_STEPS.indexOf(step);
}

/**
 * What is still missing on one step, as short messages for the player.
 * An empty list means the step is valid and Next can be used.
 * The name is only required on the review step (to finish).
 */
export function stepProblems(
  step: CreationStep,
  choices: CreationChoices,
  data: CreationData,
): string[] {
  const cls = findClass(data, choices.classId);
  switch (step) {
    case 'race': {
      const problems: string[] = [];
      if (!data.races.some((r) => r.id === choices.raceId)) problems.push('Choose a race.');
      if (!choices.sex) problems.push('Choose male or female.');
      return problems;
    }

    case 'class': {
      if (!cls) return ['Choose a class.'];
      const choice = cls.levelOneChoice;
      if (
        choice?.kind === 'fightingStyle' &&
        !choice.options.some((s) => s.name === choices.fightingStyle)
      ) {
        return ['Choose a Fighting Style.'];
      }
      return [];
    }

    case 'birthsign': {
      if (!data.birthsigns.some((b) => b.id === choices.birthsignId)) {
        return ['Choose a birthsign.'];
      }
      if (choices.birthsignId === WARRIOR_SIGN && !finishedWarwyrd(choices.birthsignRoll)) {
        const roll = choices.birthsignRoll;
        if (roll?.method === 'manual') {
          return roll.value === null ? ['Type your Warwyrd roll (1-4).'] : [WARWYRD_RANGE_MESSAGE];
        }
        return ['Roll your Warwyrd, type your own roll (1-4) or take the average.'];
      }
      return [];
    }

    case 'attributes':
      return attributeProblems(choices.baseAttributes, choices.attributePool, attributeOrder(data));

    case 'skills': {
      if (!cls) return ['Choose a class first.'];
      const { choose, options } = cls.skillProficiencies;
      const chosen = choices.chosenSkillProficiencies;
      const problems: string[] = [];
      if (chosen.some((id) => !options.includes(id)) || new Set(chosen).size !== chosen.length) {
        problems.push('Some chosen skills are not options for this class.');
      }
      if (chosen.length < choose) {
        const left = choose - chosen.length;
        problems.push(`Choose ${left} more skill${left === 1 ? '' : 's'}.`);
      } else if (chosen.length > choose) {
        problems.push(`Choose only ${choose} skills.`);
      }
      if (cls.levelOneChoice?.kind === 'expertise') {
        const proficient = [...cls.skillProficiencies.fixed, ...chosen];
        const expertise = choices.expertiseSkillIds;
        const { count } = cls.levelOneChoice;
        if (expertise.some((id) => !proficient.includes(id))) {
          problems.push('Expertise can only go to skills you are proficient in.');
        }
        if (expertise.length !== count) {
          problems.push(`Choose ${count} skills for Expertise.`);
        }
      }
      return problems;
    }

    case 'spells':
      return [];

    case 'review': {
      const problems = CREATION_STEPS.filter(
        (s) => s !== 'review' && stepProblems(s, choices, data).length > 0,
      ).map((s) => `Finish the ${STEP_LABELS[s]} step.`);
      const name = choices.name.trim();
      if (!name) problems.push('Give your character a name.');
      if (name.length > NAME_MAX_LENGTH) {
        problems.push(`Keep the name to ${NAME_MAX_LENGTH} characters.`);
      }
      return problems;
    }
  }
}

export function isStepValid(
  step: CreationStep,
  choices: CreationChoices,
  data: CreationData,
): boolean {
  return stepProblems(step, choices, data).length === 0;
}

/**
 * Whether the step indicator lets the player jump to `step`: it must be the current step,
 * or one they have already reached (up to furthestStep) with every step before it valid.
 * Future steps they haven't reached are never clickable.
 */
export function canVisit(
  step: CreationStep,
  choices: CreationChoices,
  data: CreationData,
): boolean {
  if (step === choices.currentStep) return true;
  const index = stepIndex(step);
  if (index > stepIndex(choices.furthestStep)) return false;
  return CREATION_STEPS.slice(0, index).every((s) => isStepValid(s, choices, data));
}

/** The step after `step`, or null on the last one. */
export function nextStep(step: CreationStep): CreationStep | null {
  return CREATION_STEPS[stepIndex(step) + 1] ?? null;
}

export function previousStep(step: CreationStep): CreationStep | null {
  return CREATION_STEPS[stepIndex(step) - 1] ?? null;
}

/** Moves to `step`, raising furthestStep when the player gets further than before. */
export function withStep(choices: CreationChoices, step: CreationStep): Partial<CreationChoices> {
  const furthest = stepIndex(step) > stepIndex(choices.furthestStep) ? step : choices.furthestStep;
  return { currentStep: step, furthestStep: furthest };
}
