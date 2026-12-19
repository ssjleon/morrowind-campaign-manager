/**
 * Campaigns, part 3: encounters and the initiative order. Written through the app's
 * InitiativeBackend with the app's own builders (encounter-actions.ts, playerAddPlan), so
 * what the DM screen and the sheet write is exactly what the rules accept.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import creaturesJson from '../public/data/creatures.json';
import { bestiaryEntries } from '../src/app/campaigns/bestiary';
import {
  addEnemies,
  dmCharacterEntry,
  editEntry,
  moveChanges,
  ownEntry,
  revealChange,
  sortChanges,
} from '../src/app/campaigns/encounter-actions';
import { playerAddPlan, publicName, sortedEntries } from '../src/app/campaigns/initiative-order';
import { Character, CreaturesData, EnemyDetails, InitiativeEntry, WithId } from '../src/app/models';
import { CharacterBackend } from '../src/app/services/character-backend';
import { InitiativeBackend } from '../src/app/services/initiative-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const initiative = new InitiativeBackend();
const db = () => emulatorFirebase.firestore();
const bestiary = bestiaryEntries(creaturesJson as unknown as CreaturesData);
const racer = bestiary.find((e) => e.key === 'creature:cliff-racer')!;

beforeEach(resetDatabase);
afterAll(closeAll);

async function characterOf(owner = ALICE): Promise<WithId<Character>> {
  signInAs(owner);
  return createActiveCharacter(characters, {}, owner);
}

/** Reads the order once, as the signed-in user. */
async function entriesOf(campaignId: string): Promise<WithId<InitiativeEntry>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'initiative'));
  return sortedEntries(snapshot.docs.map((d) => ({ ...(d.data() as InitiativeEntry), id: d.id })));
}

async function detailsOf(campaignId: string): Promise<WithId<EnemyDetails>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'enemies'));
  return snapshot.docs.map((d) => ({ ...(d.data() as EnemyDetails), id: d.id }));
}

/** Alice and Bob in the DM's campaign; signed in as the DM. */
async function party(start = true) {
  const campaign = await createCampaign();
  const alice = await characterOf();
  const bob = await characterOf(BOB);
  await join(alice, campaign.id);
  await join(bob, campaign.id);
  signInAs(DM);
  if (start) await initiative.startEncounter(campaign.id);
  return { campaign, alice, bob };
}

/** The encounter's enemy counter, as the DM screen reads it. */
async function lastEnemyNoOf(campaignId: string): Promise<number> {
  const snapshot = await getDoc(doc(await db(), 'campaigns', campaignId, 'encounter', 'current'));
  return (snapshot.get('lastEnemyNo') as number | undefined) ?? 0;
}

/** The DM adds `count` Cliff Racers with the given rolls (signed in as the DM). */
async function addRacers(campaignId: string, rolls: number[]): Promise<void> {
  signInAs(DM);
  const ids = await Promise.all(rolls.map(() => initiative.newId(campaignId)));
  const plan = addEnemies({
    entries: await entriesOf(campaignId),
    details: await detailsOf(campaignId),
    source: racer,
    rolls,
    ids,
    lastEnemyNo: await lastEnemyNoOf(campaignId),
  });
  await initiative.addEnemies(campaignId, plan.enemies, plan.changes, plan.lastEnemyNo);
}

/** The player's "Add to initiative" as the sheet does it (signed in as the owner). */
async function addSelf(campaignId: string, character: WithId<Character>, value: number) {
  signInAs(character.ownerId);
  const plan = playerAddPlan(await entriesOf(campaignId), character.id, value);
  if (plan.kind === 'dmSet') throw new Error('Set by the DM');
  await initiative.setCharacterEntry(campaignId, ownEntry(character, value, plan.order));
}

describe('encounters', () => {
  it('only the DM starts and ends one; members read whether one runs', async () => {
    const { campaign } = await party(false);
    signInAs(ALICE);
    await assertFails(initiative.startEncounter(campaign.id));
    signInAs(DM);
    await assertSucceeds(initiative.startEncounter(campaign.id));
    signInAs(ALICE);
    expect(
      (await getDoc(doc(await db(), 'campaigns', campaign.id, 'encounter', 'current'))).exists(),
    ).toBe(true);
    await assertFails(initiative.endEncounter(campaign.id));
    signInAs(DM);
    await assertSucceeds(initiative.endEncounter(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/encounter/current`)).toBe(0);
  });

  it('refuses another encounter id and extra fields', async () => {
    const { campaign } = await party(false);
    await assertFails(
      setDoc(doc(await db(), 'campaigns', campaign.id, 'encounter', 'second'), {
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(await db(), 'campaigns', campaign.id, 'encounter', 'current'), {
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastEnemyNo: 0,
        round: 1,
      }),
    );
  });

  it('End clears the order and the hidden details', async () => {
    const { campaign, alice } = await party();
    await addRacers(campaign.id, [12, 7]);
    await addSelf(campaign.id, alice, 15);
    signInAs(DM);
    await assertSucceeds(initiative.endEncounter(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}/enemies`)).toBe(0);
  });
});

describe('reading the order', () => {
  it('members read the public order; non-members and unverified users read nothing', async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [12]);
    signInAs(ALICE);
    expect((await entriesOf(campaign.id)).length).toBe(1);
    signInAs(MALLORY);
    await assertFails(entriesOf(campaign.id));
    await assertFails(getDoc(doc(await db(), 'campaigns', campaign.id, 'encounter', 'current')));
    signInAs(ALICE, false);
    await assertFails(entriesOf(campaign.id));
  });

  it("players can't read a hidden enemy's details; its public entry has no name", async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [12, 9]);
    signInAs(ALICE);
    const [first] = await entriesOf(campaign.id);
    expect(first).toMatchObject({ kind: 'enemy', name: null, enemyNo: 1 });
    expect(JSON.stringify(await entriesOf(campaign.id))).not.toContain('Cliff');
    await assertFails(detailsOf(campaign.id));
    await assertFails(getDoc(doc(await db(), 'campaigns', campaign.id, 'enemies', first.id)));
    signInAs(DM);
    expect((await detailsOf(campaign.id)).map((d) => d.name).sort()).toEqual([
      'Cliff Racer 1',
      'Cliff Racer 2',
    ]);
  });
});

describe('the DM', () => {
  it('adds enemies, reveals one, renames, re-rolls, reorders, sorts and removes', async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [12, 9]);
    let entries = await entriesOf(campaign.id);
    let details = await detailsOf(campaign.id);
    const [a, b] = entries;
    const aDetails = details.find((d) => d.id === a.id)!;
    await assertSucceeds(initiative.update(campaign.id, [revealChange(a.id, aDetails, true)]));
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0].name).toBe(aDetails.name);
    signInAs(DM);
    entries = await entriesOf(campaign.id);
    await assertSucceeds(
      initiative.update(campaign.id, editEntry(entries, a.id, { name: 'Racer boss', value: 3 })),
    );
    entries = await entriesOf(campaign.id);
    expect(entries.map((e) => e.id)).toEqual([b.id, a.id]);
    expect(entries[1].name).toBe('Racer boss');
    await assertSucceeds(initiative.update(campaign.id, moveChanges(entries, a.id, 0)));
    entries = await entriesOf(campaign.id);
    expect(entries.map((e) => e.id)).toEqual([a.id, b.id]);
    await assertSucceeds(initiative.update(campaign.id, sortChanges(entries)));
    expect((await entriesOf(campaign.id)).map((e) => e.id)).toEqual([b.id, a.id]);
    await assertSucceeds(initiative.remove(campaign.id, a.id, 'enemy'));
    details = await detailsOf(campaign.id);
    expect(details.map((d) => d.id)).toEqual([b.id]);
  });

  it('a second batch of the same creature continues the numbers', async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [12]);
    await addRacers(campaign.id, [5]);
    expect((await detailsOf(campaign.id)).map((d) => d.name).sort()).toEqual([
      'Cliff Racer 1',
      'Cliff Racer 2',
    ]);
  });

  it('never reuses an enemy number: add 3, remove Enemy 3, add 1 → Enemy 4', async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [15, 10, 5]);
    let entries = await entriesOf(campaign.id);
    expect(entries.map((e) => (e.kind === 'enemy' ? e.enemyNo : 0))).toEqual([1, 2, 3]);
    const third = entries.find((e) => e.kind === 'enemy' && e.enemyNo === 3)!;
    expect(publicName(third, entries)).toBe('Enemy 3');
    await assertSucceeds(initiative.remove(campaign.id, third.id, 'enemy'));
    await addRacers(campaign.id, [8]);
    entries = await entriesOf(campaign.id);
    const added = entries.find((e) => e.kind === 'enemy' && e.value === 8)!;
    expect(added).toMatchObject({ enemyNo: 4 });
    signInAs(ALICE);
    expect(publicName(added, await entriesOf(campaign.id))).toBe('Enemy 4');
    expect(await lastEnemyNoOf(campaign.id)).toBe(4);
  });

  it('refuses a reused enemy number, a lower counter, and a player raising it', async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [15, 10, 5]);
    const third = (await entriesOf(campaign.id)).find(
      (e) => e.kind === 'enemy' && e.enemyNo === 3,
    )!;
    await initiative.remove(campaign.id, third.id, 'enemy');
    const id = await initiative.newId(campaign.id);
    const reuse = addEnemies({
      entries: await entriesOf(campaign.id),
      details: await detailsOf(campaign.id),
      source: racer,
      rolls: [8],
      ids: [id],
      lastEnemyNo: 2, // as if the counter weren't read: would give Enemy 3 again
    });
    expect(reuse.enemies[0].entry.enemyNo).toBe(3);
    await assertFails(initiative.addEnemies(campaign.id, reuse.enemies, reuse.changes, 3));
    await assertFails(initiative.addEnemies(campaign.id, reuse.enemies, reuse.changes, 2));
    const encounterRef = doc(await db(), 'campaigns', campaign.id, 'encounter', 'current');
    await assertFails(updateDoc(encounterRef, { lastEnemyNo: 1, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(encounterRef, { lastEnemyNo: 5, updatedAt: serverTimestamp() }));
    signInAs(ALICE);
    const asAlice = doc(await db(), 'campaigns', campaign.id, 'encounter', 'current');
    await assertFails(updateDoc(asAlice, { lastEnemyNo: 9, updatedAt: serverTimestamp() }));
  });

  it("refuses revealing a name that isn't the enemy's real one", async () => {
    const { campaign } = await party();
    await addRacers(campaign.id, [12]);
    const [a] = await entriesOf(campaign.id);
    await assertFails(initiative.update(campaign.id, [{ id: a.id, entry: { name: 'Fake' } }]));
  });

  it("types a party member's number (set by the DM); not for strangers", async () => {
    const { campaign, alice } = await party();
    const member = { characterId: alice.id, ownerId: ALICE, name: alice.name };
    const plan = dmCharacterEntry(await entriesOf(campaign.id), member, 14);
    await assertSucceeds(initiative.setCharacterEntry(campaign.id, plan.entry, plan.changes));
    const stranger = await characterOf(MALLORY);
    signInAs(DM);
    const bad = dmCharacterEntry(
      [],
      { characterId: stranger.id, ownerId: MALLORY, name: stranger.name },
      10,
    );
    await assertFails(initiative.setCharacterEntry(campaign.id, bad.entry));
  });

  it('adds nothing without an encounter', async () => {
    const { campaign, alice } = await party(false);
    const plan = dmCharacterEntry(
      [],
      { characterId: alice.id, ownerId: ALICE, name: alice.name },
      14,
    );
    await assertFails(initiative.setCharacterEntry(campaign.id, plan.entry));
    await assertFails(addRacers(campaign.id, [12]));
  });

  it('refuses numbers out of range and extra fields', async () => {
    const { campaign, alice } = await party();
    const member = { characterId: alice.id, ownerId: ALICE, name: alice.name };
    const plan = dmCharacterEntry([], member, 14);
    await assertFails(initiative.setCharacterEntry(campaign.id, { ...plan.entry, value: 100 }));
    await assertFails(
      setDoc(doc(await db(), 'campaigns', campaign.id, 'initiative', alice.id), {
        kind: 'character',
        ...plan.entry,
        currentTurn: true,
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

describe('players', () => {
  it('add and replace their own entry while an encounter runs', async () => {
    const { campaign, alice } = await party();
    await addRacers(campaign.id, [12]);
    await assertSucceeds(addSelf(campaign.id, alice, 15));
    signInAs(ALICE);
    expect((await entriesOf(campaign.id)).map((e) => e.id)[0]).toBe(alice.id);
    await assertSucceeds(addSelf(campaign.id, alice, 4));
    const entries = await entriesOf(campaign.id);
    expect(entries.map((e) => e.id)[1]).toBe(alice.id);
    expect(entries[1]).toMatchObject({ value: 4, dmSet: false, ownerId: ALICE });
  });

  it("can't add themselves without an encounter, or after it ended", async () => {
    const { campaign, alice } = await party(false);
    await assertFails(addSelf(campaign.id, alice, 15));
    signInAs(DM);
    await initiative.startEncounter(campaign.id);
    await initiative.endEncounter(campaign.id);
    await assertFails(addSelf(campaign.id, alice, 15));
  });

  it("can't write another character's entry, or a name that isn't their character's", async () => {
    const { campaign, alice, bob } = await party();
    signInAs(ALICE);
    await assertFails(initiative.setCharacterEntry(campaign.id, ownEntry(bob, 15, 1)));
    await assertFails(
      initiative.setCharacterEntry(campaign.id, ownEntry({ ...alice, name: 'Vivec' }, 15, 1)),
    );
    await assertFails(
      initiative.setCharacterEntry(campaign.id, { ...ownEntry(alice, 15, 1), dmSet: true }),
    );
  });

  it("a non-member can't add a character", async () => {
    const { campaign } = await party();
    const stranger = await characterOf(MALLORY);
    await assertFails(addSelf(campaign.id, stranger, 15));
  });

  it("can't reorder, edit, reveal or remove others, add enemies, or start/end", async () => {
    const { campaign, alice, bob } = await party();
    await addRacers(campaign.id, [12]);
    await addSelf(campaign.id, bob, 10);
    signInAs(ALICE);
    const entries = await entriesOf(campaign.id);
    const enemy = entries.find((e) => e.kind === 'enemy')!;
    await assertFails(initiative.update(campaign.id, moveChanges(entries, bob.id, 0)));
    await assertFails(initiative.update(campaign.id, moveChanges(entries, enemy.id, 1)));
    await assertFails(initiative.update(campaign.id, [{ id: enemy.id, entry: { value: 1 } }]));
    const details = {
      name: 'x',
      baseName: 'x',
      sourceKey: 'x',
      initiativeMod: 0,
      advantage: false,
      updatedAt: null,
    };
    await assertFails(initiative.update(campaign.id, [revealChange(enemy.id, details, false)]));
    await assertFails(initiative.update(campaign.id, [{ id: bob.id, entry: { value: 20 } }]));
    await assertFails(initiative.remove(campaign.id, bob.id, 'character'));
    await assertFails(initiative.remove(campaign.id, enemy.id, 'enemy'));
    await assertFails(addRacers2(campaign.id));
    await assertFails(initiative.endEncounter(campaign.id));
    expect((await entriesOf(campaign.id)).length).toBe(2);
  });

  it('leave the order (their own entry only)', async () => {
    const { campaign, alice } = await party();
    await addSelf(campaign.id, alice, 10);
    signInAs(ALICE);
    await assertSucceeds(initiative.remove(campaign.id, alice.id, 'character'));
  });
});

/** Alice tries to add an enemy as the DM would. */
async function addRacers2(campaignId: string): Promise<void> {
  const id = await initiative.newId(campaignId);
  const plan = addEnemies({
    entries: [],
    details: [],
    source: racer,
    rolls: [12],
    ids: [id],
    lastEnemyNo: 1,
  });
  await initiative.addEnemies(campaignId, plan.enemies, plan.changes, plan.lastEnemyNo);
}

describe('set by the DM (dmSet)', () => {
  async function dmSetAlice() {
    const setup = await party();
    await addSelf(setup.campaign.id, setup.alice, 10);
    signInAs(DM);
    const entries = await entriesOf(setup.campaign.id);
    await initiative.update(setup.campaign.id, editEntry(entries, setup.alice.id, { value: 17 }));
    return setup;
  }

  it("marks the entry when the DM edits a character's number", async () => {
    const { campaign, alice } = await dmSetAlice();
    signInAs(ALICE);
    const mine = (await entriesOf(campaign.id)).find((e) => e.id === alice.id)!;
    expect(mine).toMatchObject({ value: 17, dmSet: true });
  });

  it("then the player can't replace or remove it", async () => {
    const { campaign, alice } = await dmSetAlice();
    signInAs(ALICE);
    await assertFails(initiative.setCharacterEntry(campaign.id, ownEntry(alice, 20, 1)));
    await assertFails(initiative.remove(campaign.id, alice.id, 'character'));
    await assertFails(
      updateDoc(doc(await db(), 'campaigns', campaign.id, 'initiative', alice.id), {
        dmSet: false,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('the DM removing the entry clears it: the player can roll again', async () => {
    const { campaign, alice } = await dmSetAlice();
    signInAs(DM);
    await assertSucceeds(initiative.remove(campaign.id, alice.id, 'character'));
    await assertSucceeds(addSelf(campaign.id, alice, 20));
  });

  it('the player may still leave the campaign (the entry goes with it)', async () => {
    const { campaign, alice } = await dmSetAlice();
    signInAs(ALICE);
    await assertSucceeds(campaigns.leave(await readCharacter(characters, alice.id), null));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative/${alice.id}`)).toBe(0);
  });
});

describe('leaving, removing and deleting', () => {
  it("leaving the campaign takes the player's entry out", async () => {
    const { campaign, alice } = await party();
    await addSelf(campaign.id, alice, 10);
    signInAs(ALICE);
    await assertSucceeds(campaigns.leave(await readCharacter(characters, alice.id), null));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative/${alice.id}`)).toBe(0);
    await assertFails(entriesOf(campaign.id));
  });

  it('leaving without an entry still works', async () => {
    const { alice } = await party();
    signInAs(ALICE);
    await assertSucceeds(campaigns.leave(await readCharacter(characters, alice.id), null));
  });

  it('the DM removing a member takes the entry out (with or without one)', async () => {
    const { campaign, alice } = await party();
    await addSelf(campaign.id, alice, 10);
    signInAs(DM);
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, ALICE, 'removed'),
    );
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, BOB, 'removed'),
    );
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
  });

  it('deleting a character in an encounter leaves the order with it', async () => {
    const { campaign, alice } = await party();
    await addSelf(campaign.id, alice, 10);
    signInAs(ALICE);
    await assertSucceeds(characters.deleteCharacter(await readCharacter(characters, alice.id)));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
  });

  it('deleting the campaign deletes the encounter, the order and the hidden details', async () => {
    const { campaign, alice } = await party();
    await addRacers(campaign.id, [12, 4]);
    await addSelf(campaign.id, alice, 10);
    signInAs(DM);
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/encounter/current`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}/enemies`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}`)).toBe(0);
  });

  it("a player can't delete the encounter", async () => {
    const { campaign } = await party();
    signInAs(ALICE);
    await assertFails(deleteDoc(doc(await db(), 'campaigns', campaign.id, 'encounter', 'current')));
  });
});
