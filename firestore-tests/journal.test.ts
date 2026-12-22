/**
 * The party Journal (campaigns part 6): written entries, "Only me" entries players can't read or
 * find, and the events, each posted through the app's own backends with what happened.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import creaturesJson from '../public/data/creatures.json';
import { bestiaryEntries } from '../src/app/campaigns/bestiary';
import { addEnemies } from '../src/app/campaigns/encounter-actions';
import {
  damageUpdate,
  EnemyContext,
  healUpdate,
  revealUpdate,
  ZeroChoice,
} from '../src/app/campaigns/enemy-actions';
import { defeatedEvent, eventText } from '../src/app/campaigns/journal';
import { newOffers } from '../src/app/campaigns/offers';
import {
  Character,
  CreaturesData,
  EnemyInitiativeEntry,
  EventEntry,
  JournalEntry,
  JournalFilter,
  NewJournalEvent,
  WithId,
} from '../src/app/models';
import { enemyDefenses } from '../src/app/rules/enemy-health';
import { CharacterBackend } from '../src/app/services/character-backend';
import { InitiativeBackend } from '../src/app/services/initiative-backend';
import { JournalBackend } from '../src/app/services/journal-backend';
import { OfferBackend } from '../src/app/services/offer-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { entry } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const journal = new JournalBackend();
const offers = new OfferBackend();
const initiative = new InitiativeBackend();
const db = () => emulatorFirebase.firestore();
const data = creaturesJson as unknown as CreaturesData;
const ghost = bestiaryEntries(data).find((e) => e.key === 'creature:ancestral-ghost')!;
const ghostBlock = data.creatures.find((c) => c.id === 'ancestral-ghost')!;
const ctx: EnemyContext = { bestiaryHealth: ghost.health, color: ghost.color };

beforeEach(resetDatabase);
afterAll(closeAll);

const TEXT = { title: 'Day one', text: 'We met in Balmora.', secret: false };
const dmAuthor = { authorId: DM, authorName: 'DM', characterId: null };
const authorOf = (c: WithId<Character>) => ({
  authorId: c.ownerId,
  authorName: c.name,
  characterId: c.id,
});

/** Alice and Bob in the DM's campaign; signed in as the DM. */
async function party() {
  const campaign = await createCampaign('ABC234', { maxPlayers: 4 });
  signInAs(ALICE);
  const alice = await createActiveCharacter(characters, {}, ALICE);
  await join(alice, campaign.id);
  signInAs(BOB);
  const bob = await createActiveCharacter(characters, {}, BOB);
  await join(bob, campaign.id);
  signInAs(DM);
  return { campaign, alice, bob };
}

/** What the page's own query returns, once. (A new sign-in starts with an empty cache.) */
function read(
  campaignId: string,
  isDm: boolean,
  filter: JournalFilter = 'all',
  max = 20,
): Promise<WithId<JournalEntry>[]> {
  return new Promise((resolve, reject) => {
    const stop = journal.watch(
      campaignId,
      { isDm, filter, max },
      (entries) => {
        setTimeout(() => stop());
        resolve(entries);
      },
      reject,
    );
  });
}

async function events(campaignId: string): Promise<string[]> {
  signInAs(DM);
  const list = (await read(campaignId, true, 'event', 50)) as WithId<EventEntry>[];
  return list.map((e) => eventText(e)).reverse();
}

const ref = async (campaignId: string, id: string) =>
  doc(await db(), 'campaigns', campaignId, 'journal', id);
const eventData = (e: NewJournalEvent) => ({
  type: 'event',
  secret: false,
  ...e,
  createdAt: serverTimestamp(),
});
const encounterEvent = (event: 'encounterStarted' | 'encounterEnded') =>
  eventData({ event, characterId: null, characterName: null, data: {} });

describe('written entries', () => {
  it('the DM and players write; everyone in the campaign reads, newest first', async () => {
    const { campaign, alice } = await party();
    await assertSucceeds(journal.create(campaign.id, dmAuthor, TEXT));
    signInAs(ALICE);
    await assertSucceeds(
      journal.create(campaign.id, authorOf(alice), { ...TEXT, title: '', text: 'My turn' }),
    );
    signInAs(BOB);
    const list = await read(campaign.id, false, 'written');
    expect(list.map((e) => e.type === 'written' && [e.authorName, e.text])).toEqual([
      [alice.name, 'My turn'],
      ['DM', 'We met in Balmora.'],
    ]);
    expect(list[0].createdAt).toBeInstanceOf(Date);
  });

  it('loads a page at a time', async () => {
    const { campaign } = await party();
    for (let i = 1; i <= 5; i++)
      await journal.create(campaign.id, dmAuthor, { ...TEXT, text: `${i}` });
    signInAs(ALICE);
    const texts = (l: JournalEntry[]) => l.map((e) => (e.type === 'written' ? e.text : ''));
    expect(texts(await read(campaign.id, false, 'written', 3))).toEqual(['5', '4', '3']);
    signInAs(ALICE);
    expect(texts(await read(campaign.id, false, 'written', 6))).toHaveLength(5);
    signInAs(ALICE);
    // Joined ×2 and the five.
    expect(await read(campaign.id, false, 'all')).toHaveLength(7);
    expect(await read(campaign.id, false, 'event')).toHaveLength(2);
  });

  it('authors edit and delete their own; the DM deletes any but edits only their own', async () => {
    const { campaign, alice } = await party();
    signInAs(ALICE);
    await journal.create(campaign.id, authorOf(alice), TEXT);
    const [mine] = await read(campaign.id, false, 'written');
    await assertSucceeds(journal.edit(campaign.id, mine.id, { ...TEXT, text: 'Changed' }));
    signInAs(BOB);
    await assertFails(journal.edit(campaign.id, mine.id, { ...TEXT, text: 'Bob was here' }));
    await assertFails(journal.remove(campaign.id, mine.id));
    signInAs(DM);
    await assertFails(journal.edit(campaign.id, mine.id, { ...TEXT, text: 'The DM was here' }));
    await assertFails(updateDoc(await ref(campaign.id, mine.id), { secret: true }));
    await journal.create(campaign.id, dmAuthor, TEXT);
    const theirs = (await read(campaign.id, true, 'written'))[0];
    await assertSucceeds(journal.edit(campaign.id, theirs.id, { ...TEXT, title: '' }));
    await assertSucceeds(journal.remove(campaign.id, mine.id));
    signInAs(ALICE);
    await assertFails(journal.remove(campaign.id, theirs.id));
    await journal.create(campaign.id, authorOf(alice), TEXT);
    const again = (await read(campaign.id, false, 'written'))[0];
    await assertSucceeds(journal.remove(campaign.id, again.id));
  });

  it('nobody signs as someone else, backdates or breaks the shape', async () => {
    const { campaign, alice, bob } = await party();
    signInAs(ALICE);
    const as = (author: object) =>
      journal.create(campaign.id, { ...authorOf(alice), ...author }, TEXT);
    await assertFails(as({ authorId: BOB }));
    await assertFails(as({ authorName: bob.name + 'x' }));
    await assertFails(as({ authorName: 'DM', characterId: null }));
    await assertFails(as({ characterId: bob.id }));
    await assertFails(journal.create(campaign.id, authorOf(alice), { ...TEXT, secret: true }));
    await assertFails(journal.create(campaign.id, authorOf(alice), { ...TEXT, text: '' }));
    await assertFails(
      journal.create(campaign.id, authorOf(alice), { ...TEXT, title: 'x'.repeat(101) }),
    );
    await assertFails(
      journal.create(campaign.id, authorOf(alice), { ...TEXT, text: 'x'.repeat(10001) }),
    );
    const whole = { type: 'written', ...authorOf(alice), ...TEXT, updatedAt: serverTimestamp() };
    await assertFails(
      setDoc(await ref(campaign.id, 'old'), { ...whole, createdAt: Timestamp.fromMillis(0) }),
    );
    await assertFails(
      setDoc(await ref(campaign.id, 'more'), { ...whole, createdAt: serverTimestamp(), pin: true }),
    );
    await as({});
    const [mine] = await read(campaign.id, false, 'written');
    for (const change of [
      { authorName: 'DM' },
      { createdAt: serverTimestamp() },
      { type: 'event' },
      { secret: true },
      { text: 'No new date' },
    ])
      await assertFails(updateDoc(await ref(campaign.id, mine.id), change));
  });

  it('entries of someone who left stay, with their name, and are out of their reach', async () => {
    const { campaign, alice } = await party();
    signInAs(ALICE);
    await journal.create(campaign.id, authorOf(alice), TEXT);
    const [mine] = await read(campaign.id, false, 'written');
    await campaigns.leave(await readCharacter(characters, alice.id), null);
    signInAs(ALICE);
    await assertFails(read(campaign.id, false));
    await assertFails(journal.edit(campaign.id, mine.id, TEXT));
    await assertFails(journal.remove(campaign.id, mine.id));
    await assertFails(journal.create(campaign.id, authorOf(alice), TEXT));
    signInAs(BOB);
    const [left, kept] = await read(campaign.id, false);
    expect(kept).toMatchObject({ authorName: alice.name, text: TEXT.text });
    expect(left).toMatchObject({ event: 'left', characterName: alice.name });
  });
});

describe('"Only me" entries', () => {
  async function secretEntry() {
    const p = await party();
    await journal.create(p.campaign.id, dmAuthor, { ...TEXT, text: 'He lies', secret: true });
    const [hidden] = await read(p.campaign.id, true, 'written');
    return { ...p, hidden };
  }

  it('players can not read them, alone or in lists, nor tell that they exist', async () => {
    const { campaign, hidden } = await secretEntry();
    expect(hidden).toMatchObject({ secret: true });
    signInAs(ALICE);
    // The page's query works and leaves it out.
    expect(await read(campaign.id, false, 'written')).toEqual([]);
    expect((await read(campaign.id, false)).every((e) => e.type === 'event')).toBe(true);
    // Any query that could return it is refused as a whole.
    const all = collection(await db(), 'campaigns', campaign.id, 'journal');
    await assertFails(getDocs(all));
    await assertFails(getDocs(query(all, where('secret', '==', true))));
    await assertFails(getDocs(query(all, where('type', '==', 'written'))));
    await assertFails(getDocs(query(all, where('authorId', '==', DM))));
    // Hidden and missing: the same refusal.
    const code = async (id: string) =>
      getDoc(await ref(campaign.id, id)).then(
        () => 'read',
        (e: { code: string }) => e.code,
      );
    expect(await code(hidden.id)).toBe('permission-denied');
    expect(await code('no-such-entry')).toBe(await code(hidden.id));
    await assertFails(journal.edit(campaign.id, hidden.id, TEXT));
    await assertFails(journal.remove(campaign.id, hidden.id));
  });

  it('the DM reveals one: players read it, with its own date', async () => {
    const { campaign, hidden } = await secretEntry();
    signInAs(ALICE);
    await assertFails(journal.reveal(campaign.id, hidden.id));
    signInAs(DM);
    await assertSucceeds(journal.reveal(campaign.id, hidden.id));
    signInAs(ALICE);
    const [shown] = await read(campaign.id, false, 'written');
    expect(shown).toMatchObject({ text: 'He lies', secret: false });
    expect(shown.createdAt).toEqual(hidden.createdAt);
    await assertSucceeds(getDoc(await ref(campaign.id, hidden.id)));
    // And hides it again by editing it.
    signInAs(DM);
    await assertSucceeds(journal.edit(campaign.id, hidden.id, { ...TEXT, secret: true }));
    signInAs(ALICE);
    expect(await read(campaign.id, false, 'written')).toEqual([]);
  });
});

describe('outsiders', () => {
  it('non-members and unverified accounts can do nothing', async () => {
    const { campaign, alice } = await party();
    await journal.create(campaign.id, dmAuthor, TEXT);
    const [item] = await read(campaign.id, true, 'written');
    for (const who of [
      () => signInAs(MALLORY),
      () => signInAs(ALICE, false),
      () => signInAs(DM, false),
    ]) {
      who();
      await assertFails(read(campaign.id, false));
      await assertFails(read(campaign.id, true));
      await assertFails(getDoc(await ref(campaign.id, item.id)));
      await assertFails(journal.edit(campaign.id, item.id, TEXT));
      await assertFails(journal.remove(campaign.id, item.id));
      await assertFails(journal.create(campaign.id, authorOf(alice), TEXT));
      await assertFails(journal.create(campaign.id, dmAuthor, TEXT));
      await assertFails(setDoc(await ref(campaign.id, 'e'), encounterEvent('encounterStarted')));
    }
    signInAs(MALLORY);
    const own = await createActiveCharacter(characters, {}, MALLORY);
    await assertFails(journal.create(campaign.id, authorOf(own), TEXT));
    await assertFails(journal.levelReached(campaign.id, own, 1));
  });
});

describe('party events', () => {
  it('joining, leaving and being removed', async () => {
    const { campaign, alice, bob } = await party();
    signInAs(ALICE);
    await assertSucceeds(campaigns.leave(await readCharacter(characters, alice.id), null));
    signInAs(DM);
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, BOB, 'removed'),
    );
    expect(await events(campaign.id)).toEqual([
      `${alice.name} joined the campaign.`,
      `${bob.name} joined the campaign.`,
      `${alice.name} left the campaign.`,
      `${bob.name} is no longer in the campaign.`,
    ]);
  });

  it('a deleted character leaves first, so the Journal says so', async () => {
    const { campaign, alice } = await party();
    signInAs(ALICE);
    await characters.deleteCharacter(await readCharacter(characters, alice.id));
    expect((await events(campaign.id)).at(-1)).toBe(`${alice.name} left the campaign.`);
  });

  it('none of them without the thing itself', async () => {
    const { campaign, alice, bob } = await party();
    const event = (kind: 'joined' | 'left' | 'removed', c: WithId<Character>) =>
      eventData({ event: kind, characterId: c.id, characterName: c.name, data: {} });
    for (const kind of ['joined', 'left', 'removed'] as const)
      await assertFails(setDoc(await ref(campaign.id, 'x'), event(kind, alice)));
    signInAs(ALICE);
    for (const c of [alice, bob])
      for (const kind of ['joined', 'left', 'removed'] as const)
        await assertFails(setDoc(await ref(campaign.id, 'x'), event(kind, c)));
  });
});

describe('level events', () => {
  /** Alice at `level` (the level writes themselves are in levels.test.ts). */
  async function atLevel(id: string, level: number) {
    signInAs(ALICE);
    const c = await readCharacter(characters, id);
    const entryOf = {
      health: { method: 'average', value: 5 },
      asi: null,
      subclassId: null,
      tale: null,
      choices: {},
    };
    const history = Object.fromEntries(
      Array.from({ length: level - 1 }, (_, i) => [String(i + 2), entryOf]),
    );
    await updateDoc(doc(await db(), 'characters', c.id), {
      level,
      levelHistory: history,
      updatedAt: serverTimestamp(),
    });
  }

  it('the level reached, once, only their own and only the real one', async () => {
    const { campaign, alice, bob } = await party();
    signInAs(ALICE);
    await assertFails(journal.levelReached(campaign.id, alice, 1));
    await assertFails(journal.levelReached(campaign.id, alice, 3));
    await atLevel(alice.id, 3);
    await assertFails(journal.levelReached(campaign.id, alice, 4));
    await assertFails(journal.levelReached(campaign.id, { ...alice, name: 'Vivec' }, 3));
    await assertFails(journal.levelReached(campaign.id, bob, 3));
    signInAs(BOB);
    await assertFails(journal.levelReached(campaign.id, alice, 3));
    signInAs(DM);
    await assertFails(journal.levelReached(campaign.id, alice, 3));
    signInAs(ALICE);
    await assertSucceeds(journal.levelReached(campaign.id, alice, 3));
    // Down and up again: already there.
    await assertFails(journal.levelReached(campaign.id, alice, 3));
    expect((await events(campaign.id)).at(-1)).toBe(`${alice.name} reached level 3.`);
  });
});

describe('item events', () => {
  const gift = { entry: entry('bargain-restore-health'), custom: null };
  async function offered(quiet: boolean | undefined) {
    const p = await party();
    const [offer] = newOffers({
      gift,
      quantity: 3,
      message: '',
      playerId: ALICE,
      member: { characterId: p.alice.id },
      characterName: p.alice.name,
      quiet,
    });
    await assertSucceeds(offers.create(p.campaign.id, [offer]));
    const [d] = (await getDocs(collection(await db(), 'campaigns', p.campaign.id, 'offers'))).docs;
    signInAs(ALICE);
    return { ...p, offerId: d.id, name: offer.item.name };
  }
  const itemEventOf = (c: WithId<Character>, offerId: string, name: string, quantity = 3) =>
    eventData({
      event: 'item',
      characterId: c.id,
      characterName: c.name,
      data: { offerId, name, quantity },
    });

  it('an accepted offer is posted once, in the same write', async () => {
    const { campaign, alice, offerId, name } = await offered(undefined);
    // Not before accepting it.
    await assertFails(
      setDoc(await ref(campaign.id, `item-${offerId}`), itemEventOf(alice, offerId, name)),
    );
    expect(await offers.accept(campaign.id, offerId)).toBe('done');
    expect(await offers.accept(campaign.id, offerId)).toBe('alreadyAnswered');
    expect((await events(campaign.id)).slice(2)).toEqual([
      `${alice.name} accepted 3× ${name} from the DM.`,
    ]);
    // The DM deletes it; the player can't put it back.
    await assertSucceeds(journal.remove(campaign.id, `item-${offerId}`));
    signInAs(ALICE);
    await assertFails(
      setDoc(await ref(campaign.id, `item-${offerId}`), itemEventOf(alice, offerId, name)),
    );
  });

  it('a quiet offer posts nothing, and the rules refuse its event', async () => {
    const { campaign, alice, offerId, name } = await offered(true);
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', campaign.id, 'offers', offerId), {
      status: 'accepted',
      noted: 'accepted',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(await db(), 'characters', alice.id, 'inventory', offerId), {
      catalogId: gift.entry.id,
      quantity: 3,
      equipped: false,
      acquiredBy: 'added',
      pricePaid: null,
      usesSpent: 0,
      charge: null,
      soul: null,
      customName: null,
      customEnchantment: null,
      brew: null,
      addedAt: serverTimestamp(),
    });
    batch.set(await ref(campaign.id, `item-${offerId}`), itemEventOf(alice, offerId, name));
    await assertFails(batch.commit());
    // Nor can the player make it a loud one first.
    await assertFails(
      updateDoc(doc(await db(), 'campaigns', campaign.id, 'offers', offerId), {
        quiet: false,
        updatedAt: serverTimestamp(),
      }),
    );
    expect(await offers.accept(campaign.id, offerId)).toBe('done');
    // The character's own Journal still has it.
    const log = await getDocs(collection(await db(), 'characters', alice.id, 'log'));
    expect(log.docs.some((d) => d.get('text').includes(`accepted 3× ${name}`))).toBe(true);
    expect(await events(campaign.id)).toHaveLength(2);
  });

  it('an offer from before quiet offers existed is announced', async () => {
    const { campaign, alice, offerId } = await offered(undefined);
    signInAs(DM);
    const offer = doc(await db(), 'campaigns', campaign.id, 'offers', offerId);
    const old = (await getDoc(offer)).data()!;
    delete old['quiet'];
    const older = doc(await db(), 'campaigns', campaign.id, 'offers', 'older');
    await assertSucceeds(
      setDoc(older, { ...old, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(doc(await db(), 'campaigns', campaign.id, 'offers', 'bad'), {
        ...old,
        quiet: 'yes',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    signInAs(ALICE);
    expect(await offers.accept(campaign.id, 'older')).toBe('done');
    expect((await events(campaign.id)).at(-1)).toContain(`${alice.name} accepted 3×`);
  });

  it('a declined offer is not posted; no false names, and not by somebody else', async () => {
    const { campaign, alice, bob, offerId, name } = await offered(false);
    signInAs(BOB);
    await assertFails(
      setDoc(await ref(campaign.id, `item-${offerId}`), itemEventOf(bob, offerId, name)),
    );
    signInAs(ALICE);
    const lie = writeBatch(await db());
    lie.update(doc(await db(), 'campaigns', campaign.id, 'offers', offerId), {
      status: 'declined',
      noted: 'declined',
      updatedAt: serverTimestamp(),
    });
    lie.set(await ref(campaign.id, `item-${offerId}`), itemEventOf(alice, offerId, name));
    await assertFails(lie.commit());
    await offers.decline(campaign.id, offerId);
    expect(await events(campaign.id)).toHaveLength(2);
  });
});

describe('encounter events', () => {
  async function fight(count = 1) {
    const p = await party();
    await assertSucceeds(initiative.startEncounter(p.campaign.id));
    const ids = await Promise.all(
      Array.from({ length: count }, () => initiative.newId(p.campaign.id)),
    );
    const plan = addEnemies({
      entries: [],
      details: [],
      source: ghost,
      rolls: ids.map(() => 10),
      ids,
      lastEnemyNo: 0,
    });
    await initiative.addEnemies(p.campaign.id, plan.enemies, plan.changes, plan.lastEnemyNo);
    return { ...p, ids };
  }
  const hit =
    (amount: number, zero: ZeroChoice | null) => (now: Parameters<typeof damageUpdate>[0]) =>
      damageUpdate(now, ctx, {
        amount,
        type: 'physical',
        normalWeapon: false,
        defenses: enemyDefenses(ghostBlock),
        zero,
      });
  const since = async (campaignId: string) => (await events(campaignId)).slice(3);

  it('started and ended, once each', async () => {
    const { campaign } = await fight();
    await assertFails(initiative.startEncounter(campaign.id));
    await assertSucceeds(initiative.endEncounter(campaign.id));
    // A second tab, or trying again after a failed clean-up.
    await assertSucceeds(initiative.endEncounter(campaign.id));
    expect((await events(campaign.id)).slice(2)).toEqual([
      'An encounter started.',
      'The encounter ended.',
    ]);
    for (const event of ['encounterStarted', 'encounterEnded'] as const)
      await assertFails(setDoc(await ref(campaign.id, 'x'), encounterEvent(event)));
  });

  it('hidden enemies are only a number, shown ones have their name', async () => {
    const { campaign, ids } = await fight(3);
    await initiative.changeEnemy(campaign.id, ids[1], (now) => revealUpdate(now, ctx, true));
    for (const id of ids.slice(0, 2))
      await assertSucceeds(initiative.changeEnemy(campaign.id, id, hit(99, 'dead')));
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[2], hit(99, 'remove')));
    expect(await since(campaign.id)).toEqual([
      'Enemy 1 was defeated.',
      'Ancestral Ghost 2 was defeated.',
      'Enemy 3 was defeated.',
    ]);
    // Nothing a player reads names the hidden ones.
    signInAs(ALICE);
    const raw = JSON.stringify(
      (await read(campaign.id, false, 'event', 50)).filter(
        (e) => e.type === 'event' && e.event === 'defeated' && e.data.enemyNo !== 2,
      ),
    );
    expect(raw).not.toMatch(/ghost|undead/i);
  });

  it('the rules refuse a hidden name, a living enemy and a player posting it', async () => {
    const { campaign, ids } = await fight();
    const id = `defeated-${ids[0]}`;
    const shown = { name: null, enemyNo: 1 } as EnemyInitiativeEntry;
    const post = async (name: string | null, by = id) =>
      setDoc(await ref(campaign.id, by), eventData(defeatedEvent(ids[0], { ...shown, name })));
    await assertFails(post(null));
    await initiative.changeEnemy(campaign.id, ids[0], hit(99, 'unconscious'));
    await assertFails(post(null));
    expect(await since(campaign.id)).toEqual([]);
    // Dead, with the event taken out by the DM: only the public name is accepted.
    await initiative.changeEnemy(campaign.id, ids[0], (now) => healUpdate(now, ctx, 5));
    await initiative.changeEnemy(campaign.id, ids[0], hit(99, 'dead'));
    await journal.remove(campaign.id, id);
    await assertFails(post('Ancestral Ghost'));
    await assertFails(post(null, 'another-id'));
    await assertFails(
      setDoc(await ref(campaign.id, id), {
        ...eventData(defeatedEvent(ids[0], shown)),
        data: { entryId: ids[0], name: null, enemyNo: 1, color: 'undead' },
      }),
    );
    signInAs(ALICE);
    await assertFails(post(null));
    signInAs(DM);
    await assertSucceeds(post(null));
  });

  it('killed, healed and killed again is one event; so is removing the dead', async () => {
    const { campaign, ids } = await fight(2);
    await initiative.changeEnemy(campaign.id, ids[0], hit(99, 'dead'));
    await initiative.changeEnemy(campaign.id, ids[0], (now) => healUpdate(now, ctx, 5));
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], hit(99, 'dead')));
    await assertSucceeds(initiative.remove(campaign.id, ids[0], 'enemy'));
    // Fled at full Health: removed, not defeated.
    await assertSucceeds(initiative.remove(campaign.id, ids[1], 'enemy'));
    expect(await since(campaign.id)).toEqual(['Enemy 1 was defeated.']);
  });

  it('an unconscious enemy that is removed counts', async () => {
    const { campaign, ids } = await fight();
    await initiative.changeEnemy(campaign.id, ids[0], hit(99, 'unconscious'));
    await assertSucceeds(initiative.remove(campaign.id, ids[0], 'enemy'));
    expect(await since(campaign.id)).toEqual(['Enemy 1 was defeated.']);
  });
});

describe('events stay as they are', () => {
  it('nobody edits one; the DM may delete one, players may not', async () => {
    const { campaign, alice } = await party();
    const [event] = await read(campaign.id, true, 'event');
    const edits = [{ characterName: 'Vivec' }, { data: { level: 20 } }, { secret: true }];
    for (const uid of [ALICE, BOB, DM]) {
      signInAs(uid);
      for (const change of edits)
        await assertFails(updateDoc(await ref(campaign.id, event.id), change));
      await assertFails(journal.edit(campaign.id, event.id, TEXT));
    }
    signInAs(BOB);
    await assertFails(deleteDoc(await ref(campaign.id, event.id)));
    signInAs(DM);
    await assertSucceeds(deleteDoc(await ref(campaign.id, event.id)));
    expect(await events(campaign.id)).toEqual([`${alice.name} joined the campaign.`]);
  });
});

describe('deleting the campaign', () => {
  it('deletes the whole Journal, hidden entries too, and nothing is added meanwhile', async () => {
    const { campaign, alice } = await party();
    await journal.create(campaign.id, dmAuthor, { ...TEXT, secret: true });
    await initiative.startEncounter(campaign.id);
    signInAs(ALICE);
    await journal.create(campaign.id, authorOf(alice), TEXT);
    signInAs(DM);
    const path = `campaigns/${campaign.id}/journal`;
    expect(await countAsAdmin(path)).toBe(5);
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(path)).toBe(0);
    await assertFails(journal.create(campaign.id, dmAuthor, TEXT));
  });

  it('a campaign being deleted takes no new entries', async () => {
    const { campaign, alice } = await party();
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', campaign.id), {
      status: 'deleting',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(await db(), 'joinCodes', campaign.joinCode));
    await batch.commit();
    expect((await campaigns.get(campaign.id))!.status).toBe('deleting');
    await assertFails(journal.create(campaign.id, dmAuthor, TEXT));
    signInAs(ALICE);
    await assertFails(journal.create(campaign.id, authorOf(alice), TEXT));
  });
});
