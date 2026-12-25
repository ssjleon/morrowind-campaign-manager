/**
 * Arrows, bolts and thrown weapons: shooting, enchanted pieces that hit, picking up, selling
 * and dropping meanwhile, each one batch as the sheet writes it (logic/ammo.ts). `quantity` and
 * `shot` together never rise.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteField, doc, setDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { hitSpend } from '../src/app/pages/character-sheet/logic/alchemy-actions';
import { pickUp } from '../src/app/pages/character-sheet/logic/ammo';
import { add, drop, sell } from '../src/app/pages/character-sheet/logic/armory-actions';
import { shootPiece } from '../src/app/rules/ammunition';
import { strikeOf } from '../src/app/rules/strikes';
import { Character, WithId } from '../src/app/models';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY } from './fixtures';
import { commit, entry, inventoryOf, rowOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();
const log = { kind: 'item' as const, text: 'shot 1', detail: null, flag: null };

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

async function archer(id: string, quantity: number) {
  const made = await createActiveCharacter(backend);
  return commit(backend, made, add(entry(id), quantity, made.name));
}
async function shootOne(c: WithId<Character>, id: string) {
  const { left: _, ...writes } = shootPiece((await rowOf(backend, c.id, id)).docs)!;
  return commit(backend, c, { commit: { ...writes, log } });
}
const only = async (c: WithId<Character>) => (await inventoryOf(backend, c.id))[0];
const refOf = async (c: WithId<Character>) =>
  doc(await emulatorFirebase.firestore(), 'characters', c.id, 'inventory', (await only(c)).id);

describe('ammunition', () => {
  it('shoots to the last one, then picks some up', async () => {
    let c = await archer('iron-arrow', 2);
    c = await shootOne(c, 'iron-arrow');
    expect(await only(c)).toMatchObject({ quantity: 1, shot: 1 });
    c = await shootOne(c, 'iron-arrow');
    expect(await only(c)).toMatchObject({ quantity: 0, shot: 2 });
    c = await commit(backend, c, pickUp(await rowOf(backend, c.id, 'iron-arrow'), 1, c.name));
    const left = await only(c);
    expect(left.quantity).toBe(1);
    expect('shot' in left).toBe(false);
  });

  it('losing all of them removes the item', async () => {
    let c = await archer('iron-arrow', 1);
    c = await shootOne(c, 'iron-arrow');
    await commit(backend, c, pickUp(await rowOf(backend, c.id, 'iron-arrow'), 0, c.name));
    expect(await inventoryOf(backend, c.id)).toEqual([]);
  });

  it('an enchanted arrow that hit can’t be picked up', async () => {
    const arrows = entry('arrow-of-wasting-flame');
    let c = await archer(arrows.id, 3);
    c = await shootOne(c, arrows.id);
    const spend = hitSpend({
      characterName: c.name,
      weaponName: 'Long Bow',
      weaponId: 'bow',
      strike: {
        entry: arrows,
        docs: (await rowOf(backend, c.id, arrows.id)).docs,
        strike: strikeOf(arrows)!,
      },
      poisons: {},
    });
    c = await commit(backend, c, { commit: spend.commit! });
    const left = await only(c);
    expect([left.quantity, left.shot]).toEqual([2, undefined]);
  });

  it('dropping or selling the carried ones keeps the used ones', async () => {
    for (const how of ['drop', 'sell'] as const) {
      let c = await archer('iron-arrow', 5);
      c = await shootOne(c, 'iron-arrow');
      const { docs, entry: iron } = await rowOf(backend, c.id, 'iron-arrow');
      c = await commit(
        backend,
        c,
        how === 'drop'
          ? drop('Iron Arrow', docs, 4)
          : sell({
              entry: iron!,
              docs,
              price: 10,
              count: 4,
              gold: c.gold,
              characterName: c.name,
              bonus: null,
            }),
      );
      expect(await only(c), how).toMatchObject({ quantity: 0, shot: 1 });
    }
  });

  it('refuses making pieces out of nothing', async () => {
    let c = await archer('iron-arrow', 5);
    const ref = await refOf(c);
    await assertFails(updateDoc(ref, { shot: 1 }));
    await assertFails(updateDoc(ref, { quantity: 6 }));
    await assertFails(updateDoc(ref, { quantity: 0 }));
    await assertFails(updateDoc(ref, { quantity: 5, shot: 0 }));
    c = await shootOne(c, 'iron-arrow');
    await assertFails(updateDoc(ref, { quantity: 6, shot: deleteField() }));
    await assertFails(updateDoc(ref, { quantity: 5 }));
    await assertFails(updateDoc(ref, { quantity: 6, shot: -1 }));
    await assertFails(updateDoc(ref, { quantity: 4, shot: 1.5 }));
    await assertFails(updateDoc(ref, { quantity: -1, shot: 5 }));
    await assertFails(updateDoc(ref, { quantity: 3, shot: '1' }));
    const { id: _, ...copy } = await only(c);
    await assertFails(setDoc(doc(ref.parent, 'new'), { ...copy, addedAt: serverTimestamp() }));
    signInAs(MALLORY);
    const asMallory = doc(await emulatorFirebase.firestore(), ref.path);
    await assertFails(updateDoc(asMallory, { quantity: 3, shot: 2 }));
    signInAs(ALICE);
    await assertSucceeds(updateDoc(ref, { quantity: 5, shot: deleteField() }));
  });
});
