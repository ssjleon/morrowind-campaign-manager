/**
 * Character creation (drafts saved by DraftStore, finishing on the Review step), the
 * dashboard's list, the sheet's play-state autosave and deleting a character, written by
 * the app's CharacterBackend.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDocs, updateDoc } from 'firebase/firestore';
import { buildCharacter } from '../src/app/pages/character-creation/logic/finish';
import { emptyChoices } from '../src/app/pages/character-creation/logic/creation-data';
import { completeChoices, testData } from '../src/app/pages/character-creation/logic/testing';
import {
  addCondition,
  addDefense,
  removeDefense,
} from '../src/app/pages/character-sheet/logic/actions';
import { deriveSheet, SheetState } from '../src/app/pages/character-sheet/logic/derive';
import { sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { add } from '../src/app/pages/character-sheet/logic/armory-actions';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import {
  ALICE,
  classChoices,
  createActiveCharacter,
  draftOf,
  MALLORY,
  readCharacter,
} from './fixtures';
import { commit, entry, inventoryOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

describe('character creation', () => {
  it('saves a draft from the first Next, step by step, then finishes it', async () => {
    const id = await backend.newId();
    // The first Next: only the race is picked.
    const first = { ...emptyChoices(), raceId: 'high-elf', furthestStep: 'class' as const };
    await assertSucceeds(backend.saveDraft(id, draftOf(first)));
    // Later saves, as the player goes on.
    const middle = { ...first, classId: 'mage', sex: 'male' as const, birthsignId: 'the-mage' };
    await assertSucceeds(backend.saveDraft(id, draftOf(middle)));
    const done = completeChoices();
    await assertSucceeds(backend.saveDraft(id, draftOf(done)));
    await assertSucceeds(backend.saveNewCharacter(id, buildCharacter(done, ALICE, testData)));
    const character = await readCharacter(backend, id);
    expect(character.status).toBe('active');
    expect(character.level).toBe(1);
  });

  it('a draft keeps "Enter my own roll" with nothing or a wrong number typed', async () => {
    const id = await backend.newId();
    const choices = completeChoices({ birthsignId: 'the-warrior' });
    for (const value of [null, 5]) {
      const draft = { ...draftOf(choices), birthsignRoll: { method: 'manual' as const, value } };
      await assertSucceeds(backend.saveDraft(id, draft));
    }
  });

  it('a draft with rolled attributes from the pool', async () => {
    const id = await backend.newId();
    const choices = completeChoices({
      attributePool: [{ dice: [1, 6, 5, 4], dropped: 0 }],
      baseAttributes: {
        ...completeChoices().baseAttributes,
        strength: { method: 'rolled', value: 15, poolIndex: 0 },
      },
    });
    await assertSucceeds(backend.saveDraft(id, draftOf(choices)));
  });

  it.each(testData.classes.map((c) => c.id))('finishes a %s', async (classId) => {
    const choices = completeChoices({
      ...classChoices(classId),
      ...(classId === 'mage'
        ? {}
        : { birthsignId: 'the-warrior', birthsignRoll: { method: 'rolled', value: 3 } }),
    });
    const id = await backend.newId();
    await assertSucceeds(backend.saveDraft(id, draftOf(choices)));
    await assertSucceeds(backend.saveNewCharacter(id, buildCharacter(choices, ALICE, testData)));
  });

  it('lists only my characters on the dashboard', async () => {
    await createActiveCharacter(backend);
    const mine = await backend.listMine(ALICE);
    expect(mine).toHaveLength(1);
    signInAs(MALLORY);
    expect(await backend.listMine(MALLORY)).toEqual([]);
    await assertFails(backend.listMine(ALICE));
  });

  it("refuses someone else's draft, an unverified email, and a draft for someone else", async () => {
    const id = await backend.newId();
    await backend.saveDraft(id, draftOf(completeChoices()));
    signInAs(MALLORY);
    await assertFails(backend.get(id));
    await assertFails(backend.saveDraft(id, draftOf(completeChoices(), MALLORY)));
    await assertFails(backend.saveDraft(await backend.newId(), draftOf(completeChoices(), ALICE)));
    signInAs(ALICE, false);
    await assertFails(backend.saveDraft(await backend.newId(), draftOf(completeChoices())));
  });

  it('refuses a finished character above level 1, with spent resources, or back to a draft', async () => {
    const choices = completeChoices();
    const id = await backend.newId();
    await backend.saveDraft(id, draftOf(choices));
    const built = buildCharacter(choices, ALICE, testData);
    await assertFails(backend.saveNewCharacter(id, { ...built, level: 2 }));
    await assertFails(
      backend.saveNewCharacter(id, {
        ...built,
        resources: { health: 1, magicka: 1, fatigue: 1, hitDiceSpent: 0 },
      }),
    );
    await backend.saveNewCharacter(id, built);
    await assertFails(backend.saveDraft(id, draftOf(choices)));
  });
});

describe('playing', () => {
  const ok = (result: { state: SheetState } | { problem: string }): SheetState => {
    if ('problem' in result) throw new Error(result.problem);
    return result.state;
  };

  it('autosaves the play state (SheetStore -> savePlayState)', async () => {
    const character = await createActiveCharacter(backend);
    const state = {
      ...stateOf(character),
      resources: { health: 3, magicka: 10, fatigue: 5, hitDiceSpent: 1 },
      attributeDamage: { strength: 2 },
      effects: [
        { id: 'e1', source: 'Fortify', target: 'health' as const, amount: 5 },
        {
          id: 'e2',
          source: 'Great Feather',
          target: 'carry' as const,
          kind: 'feather' as const,
          amount: 100,
          duration: '10 rounds',
          origin: 'cast' as const,
        },
        {
          id: 'e3',
          source: 'Bound Armor',
          target: 'bound' as const,
          bound: 'armor' as const,
          duration: '4 rounds',
        },
      ],
      conditions: [{ id: 'prone' as const, source: 'Trip', duration: null }],
      powerUses: { 'race:Dragon Skin': 1 },
      notes: 'Owes Fargoth 5 gold.',
    };
    await assertSucceeds(backend.savePlayState(character.id, state));
    expect((await readCharacter(backend, character.id)).notes).toBe('Owes Fargoth 5 gold.');
  });

  it('adds and removes afflictions; at most 20 added defenses', async () => {
    const character = await createActiveCharacter(backend);
    const weakness = (id: string) => ({
      id,
      defense: 'weakness' as const,
      type: 'fire' as const,
      resistEffect: false,
    });
    const view = deriveSheet(character, stateOf(character), [], sheetData);
    const label = { source: 'Weakness to Fire spell', duration: '10 rounds' };
    let state = ok(addDefense(stateOf(character), weakness('w1'), label));
    state = ok(addCondition(state, view, 'silenced', label));
    await assertSucceeds(backend.savePlayState(character.id, state));
    const saved = await readCharacter(backend, character.id);
    expect(saved.addedDefenses).toEqual(state.addedDefenses);
    expect(saved.conditions).toEqual([{ id: 'silenced', ...label }]);

    await assertSucceeds(backend.savePlayState(character.id, ok(removeDefense(state, 'w1'))));
    expect((await readCharacter(backend, character.id)).addedDefenses).toEqual([]);

    const many = (count: number) => ({
      ...state,
      addedDefenses: Array.from({ length: count }, (_, i) => ({
        ...state.addedDefenses[0],
        id: `w${i}`,
      })),
    });
    await assertSucceeds(backend.savePlayState(character.id, many(20)));
    await assertFails(backend.savePlayState(character.id, many(21)));
    signInAs(MALLORY);
    await assertFails(backend.savePlayState(character.id, many(1)));
  });

  it('refuses changing a creation choice while playing', async () => {
    const character = await createActiveCharacter(backend);
    const db = await emulatorFirebase.firestore();
    await assertFails(updateDoc(doc(db, 'characters', character.id), { raceId: 'nord' }));
    await assertFails(updateDoc(doc(db, 'characters', character.id), { gold: -1 }));
  });
});

describe('deleting', () => {
  it('a finished character with its inventory and journal', async () => {
    let character = await createActiveCharacter(backend);
    character = await commit(backend, character, add(entry('steel-longsword'), 1, character.name));
    character = await commit(backend, character, add(entry('iron-dagger'), 1, character.name));
    expect(await countAsAdmin(`characters/${character.id}/log`)).toBe(2);
    await assertSucceeds(backend.deleteCharacter(character));
    expect(await countAsAdmin(`characters/${character.id}`)).toBe(0);
    expect(await countAsAdmin(`characters/${character.id}/inventory`)).toBe(0);
    expect(await countAsAdmin(`characters/${character.id}/log`)).toBe(0);
  });

  it('a draft', async () => {
    const id = await backend.newId();
    await backend.saveDraft(id, draftOf(completeChoices()));
    await assertSucceeds(
      backend.deleteCharacter({ id, status: 'draft', ownerId: ALICE, campaignId: null }),
    );
    expect(await countAsAdmin(`characters/${id}`)).toBe(0);
  });

  it("refuses deleting someone else's character, and a journal entry while it is active", async () => {
    const character = await createActiveCharacter(backend);
    await commit(backend, character, add(entry('iron-dagger'), 1, character.name));
    const db = await emulatorFirebase.firestore();
    const [entryId] = (await getDocs(collection(db, 'characters', character.id, 'log'))).docs;
    await assertFails(deleteDoc(entryId.ref));
    signInAs(MALLORY);
    await assertFails(backend.deleteCharacter(character));
  });
});
