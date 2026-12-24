/**
 * Campaigns, part 2: the DM's read-only party sheets. The campaign's DM reads a party
 * member's character, inventory and journal (as the sheet and the party cards do), never
 * writes any of them; nobody else reads them, and a former DM loses access at once.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { campaignLine, leftText } from '../src/app/campaigns/join';
import { Character, checkLine, journalWrite, LogEntry, WithId } from '../src/app/models';
import { add } from '../src/app/pages/character-sheet/logic/armory-actions';
import { stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { CharacterBackend } from '../src/app/services/character-backend';
import { PartyLog } from '../src/app/services/party-log';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { commit, entry, inventoryOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const db = () => emulatorFirebase.firestore();

beforeEach(resetDatabase);
afterAll(closeAll);

/** A finished character of `owner` with one item and a journal line (signed in as them). */
async function characterWithGear(owner = ALICE): Promise<WithId<Character>> {
  signInAs(owner);
  const character = await createActiveCharacter(characters, {}, owner);
  return commit(characters, character, add(entry('iron-longsword'), 1, character.name));
}

async function readLog(characterId: string) {
  return getDocs(collection(await db(), 'characters', characterId, 'log'));
}

async function readItem(characterId: string, itemId: string) {
  return getDoc(doc(await db(), 'characters', characterId, 'inventory', itemId));
}

/** Everything the sheet reads must fail for the signed-in user. */
async function cannotRead(characterId: string, itemId: string): Promise<void> {
  await assertFails(characters.get(characterId));
  await assertFails(readItem(characterId, itemId));
  await assertFails(inventoryOf(characters, characterId));
  await assertFails(readLog(characterId));
}

/** Alice's character in the DM's campaign, with Bob's too; signed in as the DM. */
async function party() {
  const campaign = await createCampaign();
  const alice = await characterWithGear();
  const bob = await characterWithGear(BOB);
  await join(alice, campaign.id);
  await join(bob, campaign.id);
  signInAs(ALICE);
  const [item] = await inventoryOf(characters, alice.id);
  signInAs(DM);
  return { campaign, alice: await readAsOwner(alice.id), bob, itemId: item.id };
}

async function readAsOwner(id: string): Promise<WithId<Character>> {
  signInAs(ALICE);
  return readCharacter(characters, id);
}

describe("the DM reads the party's sheets", () => {
  it('reads the character, its inventory (get and list) and its journal', async () => {
    const { alice, itemId } = await party();
    signInAs(DM);
    expect((await characters.get(alice.id))?.name).toBe(alice.name);
    expect((await readItem(alice.id, itemId)).exists()).toBe(true);
    expect((await inventoryOf(characters, alice.id)).map((i) => i.catalogId)).toEqual([
      'iron-longsword',
    ]);
    const log = await readLog(alice.id);
    expect(log.size).toBeGreaterThan(0);
  });

  it('lists each Journal for Player rolls, everything or rolls only; players and strangers cannot', async () => {
    const { alice, bob } = await party();
    signInAs(ALICE);
    await addDoc(collection(await db(), 'characters', alice.id, 'log'), {
      ...journalWrite(alice, checkLine('Alice brewed a potion'), ALICE).entry,
      createdAt: serverTimestamp(),
    });
    /** What the page's own listener gets: the entries, or a refusal. */
    const watch = (id: string, rollsOnly: boolean) =>
      new Promise<WithId<LogEntry>[]>((resolve, reject) => {
        const stop = new PartyLog().watch(
          id,
          { rollsOnly, max: 21 },
          (list) => (resolve(list), setTimeout(() => stop())),
          reject,
        );
      });
    signInAs(DM);
    const all = await watch(alice.id, false);
    expect(all.length).toBeGreaterThan(1);
    expect((await watch(alice.id, true)).map((e) => e.text)).toEqual(['Alice brewed a potion']);
    await assertSucceeds(watch(bob.id, false));
    // Another player, a stranger and an unverified DM get neither list.
    for (const who of [() => signInAs(BOB), () => signInAs(MALLORY), () => signInAs(DM, false)]) {
      who();
      await assertFails(watch(alice.id, false));
      await assertFails(watch(alice.id, true));
    }
  });

  it('writes none of them', async () => {
    const { alice, itemId } = await party();
    signInAs(DM);
    const db0 = await db();
    // The character: play state, level, notes.
    await assertFails(
      characters.savePlayState(alice.id, { ...stateOf(alice), gold: alice.gold + 100 }),
    );
    await assertFails(
      updateDoc(doc(db0, 'characters', alice.id), {
        notes: 'The DM was here',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(db0, 'characters', alice.id), { level: 2, updatedAt: serverTimestamp() }),
    );
    await assertFails(deleteDoc(doc(db0, 'characters', alice.id)));
    // The inventory: create, update, delete.
    await assertFails(commit(characters, alice, add(entry('iron-longsword'), 1, alice.name)));
    await assertFails(characters.setEquipped(alice.id, itemId, true));
    await assertFails(deleteDoc(doc(db0, 'characters', alice.id, 'inventory', itemId)));
    // The journal.
    await assertFails(
      addDoc(collection(db0, 'characters', alice.id, 'log'), {
        ...journalWrite(alice, campaignLine('The DM writes'), DM).entry,
        createdAt: serverTimestamp(),
      }),
    );
    const [entryDoc] = (await readLog(alice.id)).docs;
    await assertFails(deleteDoc(entryDoc.ref));
    await assertFails(updateDoc(entryDoc.ref, { text: 'changed' }));
  });

  it('nobody else reads them: another user, the unverified DM, another party member', async () => {
    const { alice, itemId } = await party();
    signInAs(MALLORY);
    await cannotRead(alice.id, itemId);
    signInAs(DM, false);
    await cannotRead(alice.id, itemId);
    // Bob plays in the same campaign, but Alice's sheet isn't his.
    signInAs(BOB);
    await cannotRead(alice.id, itemId);
  });

  it('a DM of another campaign reads nothing of it', async () => {
    const { alice, itemId } = await party();
    await createCampaign('XYZ789', {}, MALLORY);
    signInAs(MALLORY);
    await cannotRead(alice.id, itemId);
  });

  it('a former DM loses access at once: character removed', async () => {
    const { campaign, alice, itemId } = await party();
    signInAs(DM);
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, ALICE, 'removed'),
    );
    await cannotRead(alice.id, itemId);
  });

  it('a former DM loses access at once: the player left', async () => {
    const { alice, itemId } = await party();
    const member = await readAsOwner(alice.id);
    await assertSucceeds(
      campaigns.leave(member, journalWrite(member, campaignLine(leftText(alice.name, 'x')), ALICE)),
    );
    signInAs(DM);
    await cannotRead(alice.id, itemId);
  });

  it('the player still reads and writes their own sheet while in the campaign', async () => {
    const { alice } = await party();
    signInAs(ALICE);
    await assertSucceeds(characters.get(alice.id));
    await assertSucceeds(readLog(alice.id));
    await assertSucceeds(commit(characters, alice, add(entry('iron-longsword'), 1, alice.name)));
  });
});
