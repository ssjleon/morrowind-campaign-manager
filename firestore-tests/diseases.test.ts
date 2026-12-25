/**
 * Diseases as the sheet writes them, all in the character's `effects`: catching and long rests
 * (SheetStore.apply -> savePlayState), and cures in the batch of the potion. Markers of traded
 * items stay as they are.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Character, DiseaseEffect, WithId } from '../src/app/models';
import {
  ActionResult,
  catchDisease,
  castSpell,
  markCured,
  takeLongRest,
} from '../src/app/pages/character-sheet/logic/actions';
import { add, useItem } from '../src/app/pages/character-sheet/logic/armory-actions';
import { deriveSheet, SheetState } from '../src/app/pages/character-sheet/logic/derive';
import {
  gainsOfPotion,
  gainsOfSpells,
  withCastGains,
  withItemGains,
} from '../src/app/pages/character-sheet/logic/spell-effects';
import { fullCatalog, sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, resetDatabase, rulesEnv, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { commit, entry, rowOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();
const tools = { roll: () => 3, newId: () => 'effect-id' };

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

const viewOf = (c: WithId<Character>) => deriveSheet(c, stateOf(c), [], sheetData, fullCatalog);

async function apply(c: WithId<Character>, result: ActionResult): Promise<WithId<Character>> {
  if ('problem' in result) throw new Error(result.problem);
  await assertSucceeds(backend.savePlayState(c.id, result.state));
  return readCharacter(backend, c.id);
}

async function sick(): Promise<WithId<Character>> {
  let c = await createActiveCharacter(backend);
  c = await apply(
    c,
    catchDisease(stateOf(c), viewOf(c), { disease: 'witbane', attributes: [] }, 'd1'),
  );
  return apply(
    c,
    takeLongRest(stateOf(c), viewOf(c), () => 3),
  );
}

const drainOf = (c: WithId<Character>) => (c.effects[0] as DiseaseEffect).drain;

describe('diseases', () => {
  it('catching, symptoms, and "Mark as cured"', async () => {
    let c = await sick();
    expect(drainOf(c)).toEqual({ intelligence: 3 });
    c = await apply(c, markCured(stateOf(c), 'd1', 'A temple'));
    expect(c.effects).toEqual([]);
  });

  it('a potion cures in one batch, and a trade marker in the inventory is untouched', async () => {
    let c = await sick();
    const id = 'trade~a_b~key~a~0';
    const marker = { tradedTo: 'trade~a_b~key~b~0', tradedAt: new Date('2026-12-20') };
    const env = await rulesEnv();
    const path = `characters/${c.id}/inventory/${id}`;
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(path).set(marker));
    const potion = entry('cure-common-disease');
    c = await commit(backend, c, add(potion, 2, c.name));
    const row = await rowOf(backend, c.id, potion.id);
    c = await commit(
      backend,
      c,
      withItemGains(useItem(potion, row.docs, c.name, 1), stateOf(c), gainsOfPotion(potion), tools),
    );
    expect(c.effects).toEqual([]);
    expect((await rowOf(backend, c.id, potion.id)).docs[0].quantity).toBe(1);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const after = (await ctx.firestore().doc(path).get()).data()!;
      expect(after['tradedTo']).toBe(marker.tradedTo);
      expect(after['tradedAt'].toDate()).toEqual(marker.tradedAt);
      expect(Object.keys(after).sort()).toEqual(['tradedAt', 'tradedTo']);
    });
  });

  it('a spell cures in the cast', async () => {
    let c = await sick();
    c = await apply(c, {
      state: {
        ...stateOf(c),
        knownSpells: [{ spellId: 'rilms-cure', source: 'added' }],
      },
      log: { kind: 'spell', text: '', detail: null, flag: null },
    } as ActionResult);
    const spell = viewOf(c).spells.find((s) => s.spell.id === 'rilms-cure')!;
    const cast = castSpell(stateOf(c), viewOf(c), spell);
    c = await apply(c, withCastGains(cast, gainsOfSpells([spell.spell]), tools));
    expect(c.effects).toEqual([]);
  });

  it('50 effects fit, 51 are refused, and nobody else writes', async () => {
    const c = await sick();
    const effects = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...c.effects[0], id: `${i}` }));
    const save = (n: number) =>
      backend.savePlayState(c.id, { ...stateOf(c), effects: effects(n) } as SheetState);
    await assertSucceeds(save(50));
    await assertFails(save(51));
    signInAs(MALLORY);
    await assertFails(save(1));
  });
});
