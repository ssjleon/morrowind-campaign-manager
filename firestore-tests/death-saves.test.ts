/**
 * Death saves as the sheet writes them: ticks, rolls and damage (SheetStore.apply ->
 * savePlayState), and the level and inventory batches that clear them by healing.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Character, NewCharacter, WithId } from '../src/app/models';
import { buildCharacter } from '../src/app/pages/character-creation/logic/finish';
import { completeChoices, testData } from '../src/app/pages/character-creation/logic/testing';
import {
  ActionResult,
  damagePool,
  deathSaveRoll,
  resetDeathSaves,
  restorePool,
  tickDeathSaves,
} from '../src/app/pages/character-sheet/logic/actions';
import { deriveSheet, SheetState } from '../src/app/pages/character-sheet/logic/derive';
import { inventoryWrite } from '../src/app/pages/character-sheet/logic/inventory-write';
import { levelWrite } from '../src/app/pages/character-sheet/logic/level-write';
import { LevelInput, levelUpResult } from '../src/app/pages/character-sheet/logic/level-wizard';
import { fullCatalog, sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, draftOf, MALLORY, readCharacter } from './fixtures';
import { fillDrafts } from './level-drafts';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();
const NONE = { successes: 0, failures: 0, massive: false };

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

const viewOf = (c: WithId<Character>) => deriveSheet(c, stateOf(c), [], sheetData, fullCatalog);

/** What SheetStore.apply and the autosaver send. */
async function apply(c: WithId<Character>, result: ActionResult): Promise<WithId<Character>> {
  if ('problem' in result) throw new Error(result.problem);
  await backend.savePlayState(c.id, resetDeathSaves(result.state, result.log).state);
  return readCharacter(backend, c.id);
}

/** At 0 Health by massive damage, with one failure. */
async function down(c: WithId<Character>): Promise<WithId<Character>> {
  c = await apply(c, damagePool(stateOf(c), viewOf(c), 'health', 500));
  expect(c.deathSaves).toEqual({ ...NONE, massive: true });
  return apply(c, damagePool(stateOf(c), viewOf(c), 'health', 2));
}

function levelInput(c: WithId<Character>): LevelInput {
  return { character: c, state: stateOf(c), items: [], data: sheetData, catalog: fullCatalog };
}

async function levelTo20(c: WithId<Character>): Promise<WithId<Character>> {
  const input = levelInput(c);
  const change = levelUpResult(input, fillDrafts(input, 20));
  if ('problem' in change) throw new Error(change.problem);
  const { save, log } = levelWrite(c, stateOf(c), change, ALICE);
  await assertSucceeds(backend.saveLevel(c.id, save, log));
  return readCharacter(backend, c.id);
}

describe('death saves', () => {
  it('damage, a tick, a roll, then healing clears them', async () => {
    let c = await down(await createActiveCharacter(backend));
    expect(c.deathSaves).toEqual({ successes: 0, failures: 1, massive: true });
    c = await apply(c, tickDeathSaves(stateOf(c), viewOf(c), 'successes', 1));
    c = await apply(c, deathSaveRoll(stateOf(c), viewOf(c), 12));
    expect(c.deathSaves).toEqual({ successes: 2, failures: 1, massive: true });
    c = await apply(c, restorePool(stateOf(c), viewOf(c), 'health', 1));
    expect(c.deathSaves).toEqual(NONE);
  });

  it('an inventory batch that heals clears them', async () => {
    const c = await down(await createActiveCharacter(backend));
    const healed = restorePool(stateOf(c), viewOf(c), 'health', 1);
    if ('problem' in healed) throw new Error(healed.problem);
    const { batch, log } = inventoryWrite(c, stateOf(c), healed, ALICE);
    await assertSucceeds(backend.commitInventory(c.id, batch, log));
    expect((await readCharacter(backend, c.id)).deathSaves).toEqual(NONE);
  });

  it('levelling 1 -> 20 in one write at 0 Health clears them', async () => {
    const c = await levelTo20(await down(await createActiveCharacter(backend)));
    expect(c).toMatchObject({ level: 20, deathSaves: NONE });
  });

  it('an older document without the newer fields saves, and levels 1 -> 20 in one write', async () => {
    const older = async () => {
      const choices = completeChoices({});
      const id = await backend.newId();
      await backend.saveDraft(id, draftOf(choices));
      const character: Partial<Character> = { ...buildCharacter(choices, ALICE, testData) };
      for (const field of [
        'conditions',
        'addedDefenses',
        'learnedIngredientEffects',
        'weaponPoisons',
        'activeFeatures',
        'tempHealth',
        'deathSaves',
      ] as const) {
        delete character[field];
      }
      await assertSucceeds(backend.saveNewCharacter(id, character as NewCharacter));
      return readCharacter(backend, id);
    };
    expect((await down(await older())).deathSaves.failures).toBe(1);
    expect((await levelTo20(await older())).level).toBe(20);
  });

  it('refuses other shapes and other users', async () => {
    const c = await createActiveCharacter(backend);
    const save = (deathSaves: unknown) =>
      backend.savePlayState(c.id, { ...stateOf(c), deathSaves } as SheetState);
    for (const bad of [
      { ...NONE, successes: 4 },
      { ...NONE, failures: -1 },
      { ...NONE, failures: 1.5 },
      { ...NONE, massive: 'yes' },
      { ...NONE, extra: 1 },
      { successes: 1, failures: 1 },
      null,
      3,
    ]) {
      await assertFails(save(bad));
    }
    await assertSucceeds(save({ successes: 3, failures: 3, massive: true }));
    signInAs(MALLORY);
    await assertFails(save({ ...NONE, failures: 1 }));
  });
});
