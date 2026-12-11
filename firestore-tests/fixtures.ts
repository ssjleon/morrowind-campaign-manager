/**
 * Characters for the rules tests, made the way the app makes them: a draft saved by
 * CharacterBackend.saveDraft (what DraftStore sends), then finished with buildCharacter and
 * saveNewCharacter (what the Review step sends).
 */
import { buildCharacter } from '../src/app/pages/character-creation/logic/finish';
import { completeChoices, testData } from '../src/app/pages/character-creation/logic/testing';
import {
  Character,
  CreationChoices,
  DraftToSave,
  NewCharacter,
  Spell,
  WithId,
} from '../src/app/models';
import { sheetData } from '../src/app/pages/character-sheet/logic/testing';
import {
  LearnHow,
  learnerOf,
  learnSpell,
  learnWrite,
} from '../src/app/pages/spellbook/logic/spell-actions';
import { CharacterBackend } from '../src/app/services/character-backend';

export const ALICE = 'alice';
export const MALLORY = 'mallory';

/**
 * Valid creation choices for a class: its first skill options, the first Fighting Style
 * (Warrior, Archer), Thief expertise on two of its skills.
 */
export function classChoices(classId: string): Partial<CreationChoices> {
  const cls = testData.classes.find((c) => c.id === classId);
  if (!cls) throw new Error(`No class ${classId}`);
  const { fixed, choose, options } = cls.skillProficiencies;
  const chosen = options.slice(0, choose);
  const level1 = cls.levelOneChoice;
  return {
    classId,
    chosenSkillProficiencies: chosen,
    fightingStyle: level1?.kind === 'fightingStyle' ? level1.options[0].name : null,
    expertiseSkillIds:
      level1?.kind === 'expertise' ? [...fixed, ...chosen].slice(0, level1.count) : [],
  };
}

/** What DraftStore saves for these choices. */
export function draftOf(choices: CreationChoices, ownerId = ALICE): DraftToSave {
  return { ...choices, status: 'draft', ownerId, campaignId: null };
}

/**
 * A finished level 1 character owned by the signed-in user (ALICE by default). Without
 * overrides: a High Elf male Mage born under The Mage, every attribute 12.
 */
export async function createActiveCharacter(
  backend: CharacterBackend,
  overrides: Partial<CreationChoices> = {},
  ownerId = ALICE,
  /** Extra fields written at finish, e.g. what an older app wrote. */
  extra: Record<string, unknown> = {},
): Promise<WithId<Character>> {
  const choices = completeChoices(overrides);
  const id = await backend.newId();
  await backend.saveDraft(id, draftOf(choices, ownerId));
  const character = { ...buildCharacter(choices, ownerId, testData), ...extra };
  await backend.saveNewCharacter(id, character as NewCharacter);
  return readCharacter(backend, id);
}

/** The character as the sheet reads it. */
export async function readCharacter(
  backend: CharacterBackend,
  id: string,
): Promise<WithId<Character>> {
  const doc = await backend.get(id);
  if (!doc || doc.status !== 'active') throw new Error(`Character ${id} is not active`);
  return doc as WithId<Character>;
}

/** A spell by id from spells.json. */
export function spellById(id: string): Spell {
  const spell = testData.spells.spells.find((s) => s.id === id);
  if (!spell) throw new Error(`No spell ${id}`);
  return spell;
}

/** Buy or Add on the Spellbook page: what Spellbook.learn() writes. */
export async function learnOnSpellbook(
  backend: CharacterBackend,
  character: WithId<Character>,
  spell: Spell,
  how: LearnHow,
): Promise<WithId<Character>> {
  const learner = learnerOf(character, {
    classes: testData.classes,
    casterTracks: sheetData.casterTracks,
  });
  if (!learner) throw new Error('No class');
  const state = { knownSpells: character.knownSpells, gold: character.gold };
  const result = learnSpell(spell, learner, state, how, character.name);
  if ('problem' in result) throw new Error(result.problem);
  const { playState, log } = learnWrite(character, result.learned, character.ownerId);
  await backend.learnSpell(character.id, playState, log);
  return readCharacter(backend, character.id);
}
