/**
 * Campaigns, part 1: creating, the join code preview, join requests and the DM's answers,
 * removing, leaving and deleting, written by the app's CampaignBackend (and
 * CharacterBackend), plus every refusal the rules must make.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  answerText,
  campaignLine,
  leftText,
  newJoinRequest,
  previewOf,
} from '../src/app/campaigns/join';
import { completeChoices } from '../src/app/pages/character-creation/logic/testing';
import { journalWrite } from '../src/app/models';
import { CharacterBackend } from '../src/app/services/character-backend';
import {
  BOB,
  campaigns,
  createCampaign,
  DM,
  join,
  requestOf,
  sendRequest,
  SETTINGS,
} from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, draftOf, MALLORY, readCharacter } from './fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();

const db = () => emulatorFirebase.firestore();

/** A finished character of `owner` (signed in as them afterwards). */
async function characterOf(owner = ALICE) {
  signInAs(owner);
  return createActiveCharacter(characters, {}, owner);
}

async function adminGet(path: string): Promise<Record<string, unknown> | null> {
  const { rulesEnv } = await import('./emulator');
  let data: Record<string, unknown> | null = null;
  await (
    await rulesEnv()
  ).withSecurityRulesDisabled(async (context) => {
    const snapshot = await context.firestore().doc(path).get();
    data = snapshot.exists ? (snapshot.data() as Record<string, unknown>) : null;
  });
  return data;
}

beforeEach(resetDatabase);
afterAll(closeAll);

describe('watching the campaign', () => {
  it('a new member shows up only once the DM can read their character', async () => {
    const campaign = await createCampaign('ABC234');
    const character = await characterOf();
    await sendRequest(character, 'ABC234');
    const request = await requestOf(character.id);
    let stop = () => {};
    const read = new Promise<unknown>((resolve, reject) => {
      stop = campaigns.watch(
        campaign.id,
        (c) => {
          if (c?.members[ALICE]) characters.watch(character.id, resolve, reject);
        },
        reject,
      );
    });
    await campaigns.get(campaign.id);
    await campaigns.accept(campaign, request);
    expect(await read).toMatchObject({ id: character.id, campaignId: campaign.id });
    stop();
  });
});

describe('creating a campaign', () => {
  it('creates the campaign and its preview; any verified user with the code reads the preview', async () => {
    const campaign = await createCampaign('ABC234');
    expect(campaign).toMatchObject({ ...SETTINGS, dmId: DM, members: {}, status: 'active' });
    signInAs(MALLORY);
    expect(await campaigns.preview('ABC234')).toEqual(previewOf(campaign.id, campaign));
    expect(await campaigns.preview('ZZZ999')).toBeNull();
    signInAs(MALLORY, false);
    await assertFails(campaigns.preview('ABC234'));
  });

  it.each([
    ['a name over 60 characters', { name: 'x'.repeat(61) }, 'ABC234'],
    ['an empty name', { name: '' }, 'ABC234'],
    ['13 players', { maxPlayers: 13 }, 'ABC234'],
    ['starting level 21', { startingLevel: 21 }, 'ABC234'],
    ['table rules over 5000 characters', { tableRules: 'x'.repeat(5001) }, 'ABC234'],
    ['a code with look-alikes', {}, 'ABC0O1'],
    ['a code of 5 characters', {}, 'ABC23'],
  ])('refuses %s', async (_, settings, code) => {
    signInAs(DM);
    const id = await campaigns.newId();
    await assertFails(
      campaigns.create(id, { uid: DM, name: 'Dmitri' }, { ...SETTINGS, ...settings }, code),
    );
  });

  it('refuses a campaign for someone else, an unverified DM, and a campaign without its preview', async () => {
    signInAs(MALLORY);
    let id = await campaigns.newId();
    await assertFails(campaigns.create(id, { uid: DM, name: 'Dmitri' }, SETTINGS, 'ABC234'));
    signInAs(DM, false);
    id = await campaigns.newId();
    await assertFails(campaigns.create(id, { uid: DM, name: 'Dmitri' }, SETTINGS, 'ABC234'));
    signInAs(DM);
    await assertFails(
      setDoc(doc(await db(), 'campaigns', id), {
        ...SETTINGS,
        dmId: DM,
        dmName: 'Dmitri',
        joinCode: 'ABC234',
        members: {},
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('refuses a code already in use (the preview belongs to the other campaign)', async () => {
    await createCampaign('ABC234');
    signInAs(MALLORY);
    const id = await campaigns.newId();
    await assertFails(campaigns.create(id, { uid: MALLORY, name: 'M' }, SETTINGS, 'ABC234'));
  });

  it("refuses another user's preview changes, and listing codes or someone else's campaigns", async () => {
    const campaign = await createCampaign('ABC234');
    signInAs(MALLORY);
    const ref = doc(await db(), 'joinCodes', 'ABC234');
    await assertFails(updateDoc(ref, { name: 'Hijacked' }));
    await assertFails(
      setDoc(doc(await db(), 'joinCodes', 'MMM234'), previewOf(campaign.id, campaign)),
    );
    await assertFails(updateDoc(ref, { maxPlayers: 12 }));
    await assertFails(getDocs(collection(await db(), 'joinCodes')));
    await assertFails(getDocs(query(collection(await db(), 'campaigns'), where('dmId', '==', DM))));
    await assertSucceeds(
      getDocs(query(collection(await db(), 'campaigns'), where('dmId', '==', MALLORY))),
    );
    await assertFails(campaigns.get(campaign.id));
    await assertFails(campaigns.saveSettings(campaign, { ...SETTINGS, name: 'Mine now' }));
    await assertFails(campaigns.deleteCampaign(campaign.id));
    signInAs(DM);
    expect((await campaigns.listMine(DM)).map((c) => c.id)).toEqual([campaign.id]);
  });
});

describe('settings and codes', () => {
  it('saves settings with the preview; refuses changing only the campaign', async () => {
    let campaign = await createCampaign();
    const settings = { ...SETTINGS, name: 'The Blight', maxPlayers: 5 };
    await assertSucceeds(campaigns.saveSettings(campaign, settings));
    campaign = (await campaigns.get(campaign.id))!;
    expect((await campaigns.preview('ABC234'))?.name).toBe('The Blight');
    // The preview would go stale.
    await assertFails(
      updateDoc(doc(await db(), 'campaigns', campaign.id), {
        name: 'Stale',
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('refuses Max players below the characters in the campaign', async () => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 3 });
    const alice = await characterOf(ALICE);
    const bob = await characterOf(BOB);
    await join(alice, campaign.id);
    const joined = await join(bob, campaign.id);
    await assertFails(campaigns.saveSettings(joined, { ...SETTINGS, maxPlayers: 1 }));
    await assertSucceeds(campaigns.saveSettings(joined, { ...SETTINGS, maxPlayers: 2 }));
  });

  it('a new code: the old code and link stop working, requests with it are refused', async () => {
    const campaign = await createCampaign('ABC234');
    const alice = await characterOf();
    signInAs(ALICE);
    const oldPreview = (await campaigns.preview('ABC234'))!;
    signInAs(DM);
    await assertSucceeds(campaigns.newCode(campaign, 'XYZ789'));
    signInAs(ALICE);
    expect(await campaigns.preview('ABC234')).toBeNull();
    expect((await campaigns.preview('XYZ789'))?.campaignId).toBe(campaign.id);
    await assertFails(
      campaigns.sendRequest(
        newJoinRequest(alice, oldPreview, 'ABC234', 'Alice'),
        journalWrite(alice, campaignLine('asked'), ALICE),
      ),
    );
    await assertSucceeds(sendRequest(alice, 'XYZ789'));
  });

  it('refuses a new code that keeps the old one working', async () => {
    const campaign = await createCampaign('ABC234');
    signInAs(DM);
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', campaign.id), {
      joinCode: 'XYZ789',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(await db(), 'joinCodes', 'XYZ789'), previewOf(campaign.id, campaign));
    await assertFails(batch.commit());
  });
});

describe('join requests', () => {
  it('sends a request with its journal line; the DM sees it, other users do not', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await assertSucceeds(sendRequest(alice, 'ABC234'));
    expect(await countAsAdmin(`characters/${alice.id}/log`)).toBe(1);
    const request = await requestOf(alice.id);
    expect(request).toMatchObject({
      status: 'pending',
      campaignId: campaign.id,
      character: { name: alice.name, level: 1 },
    });
    const pending = await getDocs(
      query(
        collection(await db(), 'joinRequests'),
        where('dmId', '==', DM),
        where('campaignId', '==', campaign.id),
        where('status', '==', 'pending'),
      ),
    );
    expect(pending.size).toBe(1);
    signInAs(MALLORY);
    await assertFails(campaigns.getRequest(alice.id));
    await assertFails(
      getDocs(query(collection(await db(), 'joinRequests'), where('dmId', '==', DM))),
    );
    // A missing request reads as missing (the sheet watches it).
    expect(await campaigns.getRequest('no-such-character')).toBeNull();
  });

  it('refuses a wrong code', async () => {
    await createCampaign('ABC234');
    const alice = await characterOf();
    const preview = (await campaigns.preview('ABC234'))!;
    await assertFails(
      campaigns.sendRequest(
        newJoinRequest(alice, preview, 'ZZZ999', 'Alice'),
        journalWrite(alice, campaignLine('asked'), ALICE),
      ),
    );
  });

  it('refuses a full campaign', async () => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 1 });
    const bob = await characterOf(BOB);
    await join(bob, campaign.id);
    const alice = await characterOf();
    await assertFails(sendRequest(alice, 'ABC234'));
  });

  it('refuses a character already in a campaign, or with a pending request', async () => {
    const first = await createCampaign('ABC234');
    const second = await createCampaign('XYZ789', {}, BOB);
    const alice = await characterOf();
    await join(alice, first.id);
    signInAs(ALICE);
    await assertFails(sendRequest(await readCharacter(characters, alice.id), 'XYZ789'));

    const other = await characterOf();
    await assertSucceeds(sendRequest(other, 'XYZ789'));
    await assertFails(sendRequest(other, 'ABC234'));
    expect((await requestOf(other.id, BOB)).campaignId).toBe(second.id);
  });

  it("refuses a second character of the same player, and the DM's own character", async () => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 4 });
    const alice = await characterOf();
    await join(alice, campaign.id);
    const second = await characterOf();
    await assertFails(sendRequest(second, 'ABC234'));
    const own = await characterOf(DM);
    await assertFails(sendRequest(own, 'ABC234'));
  });

  it("refuses a draft, someone else's character and a summary that doesn't match", async () => {
    await createCampaign();
    const alice = await characterOf();
    signInAs(ALICE);
    const preview = (await campaigns.preview('ABC234'))!;
    const log = journalWrite(alice, campaignLine('asked'), ALICE);

    const draftId = await characters.newId();
    await characters.saveDraft(draftId, draftOf(completeChoices()));
    await assertFails(
      campaigns.sendRequest(newJoinRequest({ ...alice, id: draftId }, preview, 'ABC234', 'A'), log),
    );

    const lied = newJoinRequest(alice, preview, 'ABC234', 'Alice');
    await assertFails(
      campaigns.sendRequest({ ...lied, character: { ...lied.character, level: 5 } }, log),
    );

    signInAs(MALLORY);
    await assertFails(campaigns.sendRequest(newJoinRequest(alice, preview, 'ABC234', 'M'), log));
    await assertFails(
      campaigns.sendRequest(
        { ...newJoinRequest(alice, preview, 'ABC234', 'M'), ownerId: MALLORY },
        journalWrite(alice, campaignLine('asked'), MALLORY),
      ),
    );
    signInAs(ALICE, false);
    await assertFails(campaigns.sendRequest(newJoinRequest(alice, preview, 'ABC234', 'A'), log));
  });

  it('the player cancels a pending request with a journal line', async () => {
    await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    signInAs(ALICE);
    await assertSucceeds(
      campaigns.closeRequest(alice.id, journalWrite(alice, campaignLine('cancelled'), ALICE)),
    );
    expect(await campaigns.getRequest(alice.id)).toBeNull();
  });
});

describe("the DM's answers", () => {
  it('accepting puts the character in the campaign', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    const joined = await join(alice, campaign.id);
    expect(joined.members[ALICE]).toEqual({
      characterId: alice.id,
      playerName: 'Player alice',
      characterName: alice.name,
    });
    expect((await campaigns.preview('ABC234'))?.playerCount).toBe(1);
    expect((await requestOf(alice.id)).status).toBe('accepted');
    signInAs(ALICE);
    expect((await readCharacter(characters, alice.id)).campaignId).toBe(campaign.id);
    // A member reads the campaign; the player confirms the answer with a journal line.
    expect((await campaigns.get(campaign.id))?.name).toBe(SETTINGS.name);
    await assertSucceeds(
      campaigns.closeRequest(
        alice.id,
        journalWrite(alice, campaignLine(answerText('accepted', alice.name, SETTINGS.name)), ALICE),
      ),
    );
  });

  it('refuses accepting by another user', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    const request = await requestOf(alice.id);
    signInAs(MALLORY);
    await assertFails(campaigns.accept(campaign, request));
  });

  it('refuses a player putting their own character in, even with a pending request', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    signInAs(ALICE);
    await assertFails(
      updateDoc(doc(await db(), 'characters', alice.id), {
        campaignId: campaign.id,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('refuses the DM putting in a character nobody asked for, or changing anything else', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    signInAs(DM);
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'characters', alice.id), {
      campaignId: campaign.id,
      updatedAt: serverTimestamp(),
    });
    batch.update(
      doc(await db(), 'campaigns', campaign.id),
      new FieldPath('members', ALICE),
      { characterId: alice.id, playerName: 'Alice' },
      'updatedAt',
      serverTimestamp(),
    );
    batch.set(
      doc(await db(), 'joinCodes', 'ABC234'),
      previewOf(campaign.id, {
        ...campaign,
        members: { [ALICE]: { characterId: alice.id, playerName: 'Alice' } },
      }),
    );
    await assertFails(batch.commit());

    await join(alice, campaign.id);
    await assertFails(
      updateDoc(doc(await db(), 'characters', alice.id), {
        gold: 9999,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('refuses accepting when the campaign is full', async () => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 1 });
    const alice = await characterOf();
    const bob = await characterOf(BOB);
    await sendRequest(alice, 'ABC234');
    await sendRequest(bob, 'ABC234');
    await assertSucceeds(campaigns.accept(campaign, await requestOf(alice.id)));
    const full = (await campaigns.get(campaign.id))!;
    await assertFails(campaigns.accept(full, await requestOf(bob.id)));
  });

  it('declining; the player sees it and confirms it', async () => {
    await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    signInAs(DM);
    await assertSucceeds(campaigns.answer(alice.id, 'declined'));
    signInAs(ALICE);
    expect((await campaigns.getRequest(alice.id))?.status).toBe('declined');
    await assertSucceeds(
      campaigns.closeRequest(alice.id, journalWrite(alice, campaignLine('declined'), ALICE)),
    );
    // And may ask again.
    await assertSucceeds(sendRequest(alice, 'ABC234'));
  });

  it('refuses the player answering their own request', async () => {
    await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    signInAs(ALICE);
    await assertFails(campaigns.answer(alice.id, 'declined'));
  });
});

describe('removing and leaving', () => {
  it('the DM removes a character: released, notice, count', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(ALICE);
    await campaigns.closeRequest(alice.id, null);
    signInAs(DM);
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, ALICE, 'removed'),
    );
    expect((await campaigns.get(campaign.id))?.members).toEqual({});
    expect((await campaigns.preview('ABC234'))?.playerCount).toBe(0);
    signInAs(ALICE);
    expect((await readCharacter(characters, alice.id)).campaignId).toBeNull();
    expect((await campaigns.getRequest(alice.id))?.status).toBe('removed');
    await assertFails(campaigns.get(campaign.id));
    // The DM no longer reads the character.
    signInAs(DM);
    await assertFails(characters.get(alice.id));
  });

  it('refuses another user removing a member', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    const joined = await join(alice, campaign.id);
    signInAs(MALLORY);
    await assertFails(campaigns.removeMember(joined, ALICE, 'removed'));
    // Nor a member removing another member.
    const bob = await characterOf(BOB);
    await join(bob, campaign.id);
    signInAs(BOB);
    await assertFails(
      updateDoc(
        doc(await db(), 'campaigns', campaign.id),
        new FieldPath('members', ALICE),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
  });

  it('the player leaves with a journal line', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(ALICE);
    const member = await readCharacter(characters, alice.id);
    await assertSucceeds(
      campaigns.leave(member, journalWrite(member, campaignLine(leftText(alice.name, 'x')), ALICE)),
    );
    expect((await readCharacter(characters, alice.id)).campaignId).toBeNull();
    signInAs(DM);
    expect((await campaigns.get(campaign.id))?.members).toEqual({});
    expect((await campaigns.preview('ABC234'))?.playerCount).toBe(0);
  });

  it('refuses leaving without giving up the place in the campaign', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(ALICE);
    await assertFails(
      updateDoc(doc(await db(), 'characters', alice.id), {
        campaignId: null,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('the DM reads party members, not characters outside the campaign', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    const bob = await characterOf(BOB);
    await join(alice, campaign.id);
    await sendRequest(bob, 'ABC234');
    signInAs(DM);
    expect((await characters.get(alice.id))?.name).toBe(alice.name);
    await assertFails(characters.get(bob.id));
    signInAs(MALLORY);
    await assertFails(characters.get(alice.id));
  });

  it('deleting a character in a campaign leaves it first', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(ALICE);
    await assertSucceeds(characters.deleteCharacter(await readCharacter(characters, alice.id)));
    expect(await countAsAdmin(`characters/${alice.id}`)).toBe(0);
    expect(await countAsAdmin(`joinRequests/${alice.id}`)).toBe(0);
    signInAs(DM);
    expect((await campaigns.get(campaign.id))?.members).toEqual({});
    expect((await campaigns.preview('ABC234'))?.playerCount).toBe(0);
  });

  it('deleting a character with a pending request deletes the request', async () => {
    await createCampaign();
    const alice = await characterOf();
    await sendRequest(alice, 'ABC234');
    signInAs(ALICE);
    await assertSucceeds(characters.deleteCharacter(alice));
    expect(await countAsAdmin(`joinRequests/${alice.id}`)).toBe(0);
  });
});

describe('deleting a campaign', () => {
  it('releases every character with a notice, closes pending requests, deletes the rest', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    const bob = await characterOf(BOB);
    await join(alice, campaign.id);
    await sendRequest(bob, 'ABC234');
    signInAs(DM);
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}`)).toBe(0);
    expect(await countAsAdmin('joinCodes/ABC234')).toBe(0);
    expect((await adminGet(`characters/${alice.id}`))?.['campaignId']).toBeNull();
    expect((await adminGet(`joinRequests/${alice.id}`))?.['status']).toBe('closed');
    expect((await adminGet(`joinRequests/${bob.id}`))?.['status']).toBe('closed');
    // The characters are untouched otherwise.
    expect(await countAsAdmin(`characters/${bob.id}`)).toBe(1);
  });

  it('a deletion that stopped halfway finishes when run again; no requests meanwhile', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(DM);
    // Only the first step: marked deleting, the code gone.
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', campaign.id), {
      status: 'deleting',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(await db(), 'joinCodes', 'ABC234'));
    await assertSucceeds(batch.commit());
    const bob = await characterOf(BOB);
    signInAs(BOB);
    await assertFails(
      campaigns.sendRequest(
        newJoinRequest(bob, previewOf(campaign.id, campaign), 'ABC234', 'Bob'),
        journalWrite(bob, campaignLine('asked'), BOB),
      ),
    );
    signInAs(DM);
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}`)).toBe(0);
  });

  it('refuses deleting a campaign that still has members', async () => {
    const campaign = await createCampaign();
    const alice = await characterOf();
    await join(alice, campaign.id);
    signInAs(DM);
    const ref = doc(await db(), 'campaigns', campaign.id);
    const batch = writeBatch(await db());
    batch.update(ref, { status: 'deleting', updatedAt: serverTimestamp() });
    batch.delete(doc(await db(), 'joinCodes', 'ABC234'));
    await batch.commit();
    const { deleteDoc } = await import('firebase/firestore');
    await assertFails(deleteDoc(ref));
    expect((await getDoc(ref)).exists()).toBe(true);
  });
});
