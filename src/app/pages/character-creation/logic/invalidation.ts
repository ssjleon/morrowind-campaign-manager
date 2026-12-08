import { AttributeDiceSet, CreationChoices } from '../../../models';
import { rolledCount, withoutRolled } from './attribute-pool';
import { CreationData, findClass, skillName, WARRIOR_SIGN } from './creation-data';

/** A change to an earlier choice that can make later choices invalid. */
export type CreationChange =
  | { kind: 'class'; classId: string }
  /** `warwyrdDice`: a fresh roll, passed when switching to The Warrior. */
  | { kind: 'birthsign'; birthsignId: string; warwyrdDice?: number[] }
  | { kind: 'skillOff'; skillId: string }
  | { kind: 'reroll'; pool: AttributeDiceSet[] };

export interface ChangeResult {
  /** What to save. */
  patch: Partial<CreationChoices>;
  /** What the change clears, for the confirmation; empty means no need to ask. */
  lost: string[];
}

/**
 * Works out a change and what it throws away. Only what became invalid is cleared:
 * - a new class clears the chosen skills, Fighting Style and Expertise;
 * - leaving The Warrior clears the Warwyrd roll;
 * - unticking a skill clears Expertise in that skill;
 * - rerolling the pool clears the rolled scores (typed scores stay).
 * Race, sex, name and attribute edits clear nothing, so they don't go through here.
 */
export function applyChange(
  choices: CreationChoices,
  change: CreationChange,
  data: CreationData,
): ChangeResult {
  switch (change.kind) {
    case 'class': {
      if (change.classId === choices.classId) return { patch: {}, lost: [] };
      const lost: string[] = [];
      const old = findClass(data, choices.classId);
      if (choices.chosenSkillProficiencies.length) {
        lost.push(`Your chosen skills (${names(data, choices.chosenSkillProficiencies)})`);
      }
      if (choices.fightingStyle) lost.push(`Your Fighting Style (${choices.fightingStyle})`);
      if (choices.expertiseSkillIds.length) {
        lost.push(`Your Expertise (${names(data, choices.expertiseSkillIds)})`);
      }
      return {
        patch: {
          classId: change.classId,
          chosenSkillProficiencies: [],
          fightingStyle: null,
          expertiseSkillIds: [],
        },
        // Nothing to lose when no class was picked before.
        lost: old ? lost : [],
      };
    }

    case 'birthsign': {
      if (change.birthsignId === choices.birthsignId) return { patch: {}, lost: [] };
      const toWarrior = change.birthsignId === WARRIOR_SIGN;
      const lost =
        choices.birthsignId === WARRIOR_SIGN && choices.birthsignRoll?.value != null
          ? [`Your Warwyrd roll (${choices.birthsignRoll.value})`]
          : [];
      const dice = toWarrior ? (change.warwyrdDice ?? null) : null;
      return {
        patch: {
          birthsignId: change.birthsignId,
          warwyrdDice: dice,
          birthsignRoll: dice ? { method: 'rolled', value: Math.max(...dice) } : null,
        },
        lost,
      };
    }

    case 'skillOff': {
      const chosen = choices.chosenSkillProficiencies.filter((id) => id !== change.skillId);
      const hadExpertise = choices.expertiseSkillIds.includes(change.skillId);
      return {
        patch: {
          chosenSkillProficiencies: chosen,
          ...(hadExpertise
            ? { expertiseSkillIds: choices.expertiseSkillIds.filter((id) => id !== change.skillId) }
            : {}),
        },
        lost: hadExpertise ? [`Your Expertise in ${skillName(data, change.skillId)}`] : [],
      };
    }

    case 'reroll': {
      const count = rolledCount(choices.baseAttributes);
      return {
        patch: {
          attributePool: change.pool,
          baseAttributes: withoutRolled(choices.baseAttributes),
        },
        lost: count
          ? [`The ${count} rolled score${count === 1 ? '' : 's'} you assigned (typed scores stay)`]
          : [],
      };
    }
  }
}

function names(data: CreationData, ids: string[]): string {
  return ids.map((id) => skillName(data, id)).join(', ');
}
