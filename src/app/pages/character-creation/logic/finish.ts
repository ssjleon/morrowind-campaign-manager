import { AttributeId, AttributeRoll, CreationChoices, NewCharacter } from '../../../models';
import { startingSpells } from '../../../rules/starting-spells';
import { attributeOrder, CreationData, findClass, finishedWarwyrd } from './creation-data';
import { isStepValid } from './steps';

/**
 * Turns the wizard's choices into a level 1 character. Throws if a step is not valid
 * (the Create button is disabled until then, so that would be a bug).
 *
 * Draft-only fields (steps, the attribute pool, Warwyrd dice, pool indexes) are left out.
 * The character starts with no equipment, 0 gold, its free starting spells, and
 * resources null (= full).
 */
export function buildCharacter(
  choices: CreationChoices,
  ownerId: string,
  data: CreationData,
): NewCharacter {
  if (!isStepValid('review', choices, data)) {
    throw new Error('buildCharacter: the choices are not complete');
  }
  const cls = findClass(data, choices.classId)!;

  const baseAttributes = Object.fromEntries(
    attributeOrder(data).map((a): [AttributeId, AttributeRoll] => {
      const score = choices.baseAttributes[a]!;
      return [a, { method: score.method, value: score.value }];
    }),
  ) as Record<AttributeId, AttributeRoll>;

  return {
    status: 'active',
    ownerId,
    campaignId: null,
    name: choices.name.trim(),
    sex: choices.sex!,
    raceId: choices.raceId!,
    birthsignId: choices.birthsignId!,
    // Valid here (checked above); a non-Warrior sign has none.
    birthsignRoll: finishedWarwyrd(choices.birthsignRoll),
    classId: cls.id,
    fightingStyle: cls.levelOneChoice?.kind === 'fightingStyle' ? choices.fightingStyle : null,
    subclassId: null,
    bardTales: [],
    level: 1,
    baseAttributes,
    attributeScoreImprovements: [],
    healthRolls: [],
    chosenSkillProficiencies: [...choices.chosenSkillProficiencies],
    expertiseSkillIds:
      cls.levelOneChoice?.kind === 'expertise' ? [...choices.expertiseSkillIds] : [],
    knownSpellIds: startingSpells(cls, data.spells).map((s) => s.id),
    knownShoutIds: [],
    gold: 0,
    resources: null,
  };
}
