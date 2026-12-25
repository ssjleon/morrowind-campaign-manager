/**
 * Trades between players (campaigns/{id}/trades), through the app's TradeBackend: gifts and
 * two-way trades of every kind of item, everything that can happen in between, and what a
 * modified app could try (raw writes). After each, every item exists exactly once.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { newOffers } from '../src/app/campaigns/offers';
import { pairId, picksFrom, receivedId, tradeId, TradePick } from '../src/app/campaigns/trades';
import { ITEM_GONE_MESSAGE, writeErrorMessage } from '../src/app/core/firestore-errors';
import { Character, CustomItem, Trade, WithId } from '../src/app/models';
import { drop, longRestCharges, sell } from '../src/app/pages/character-sheet/logic/armory-actions';
import { fullCatalog } from '../src/app/pages/character-sheet/logic/testing';
import { blankCustomItem, customItemEntry } from '../src/app/rules/custom-items';
import { CharacterBackend } from '../src/app/services/character-backend';
import { OfferBackend } from '../src/app/services/offer-backend';
import {
  ALREADY_OPEN,
  ITEM_CHANGED,
  OWN_ITEM_CHANGED,
  TradeActor,
  TradeBackend,
} from '../src/app/services/trade-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import {
  closeAll,
  countAsAdmin,
  emulatorFirebase,
  resetDatabase,
  rulesEnv,
  signInAs,
} from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { catalogFor, commit, entry, inventoryOf, rowOf, spellsById } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const trades = new TradeBackend();
const offers = new OfferBackend();
const db = () => emulatorFirebase.firestore();
const CAROL = 'carol';

beforeEach(resetDatabase);
afterAll(closeAll);

const actor = (c: WithId<Character>): TradeActor => ({
  uid: c.ownerId,
  characterId: c.id,
  name: c.name,
});
const partner = (c: WithId<Character>) => ({
  uid: c.ownerId,
  characterId: c.id,
  label: `Player ${c.ownerId}`,
});

async function party() {
  const campaign = await createCampaign('ABC234', { maxPlayers: 4 });
  const made: WithId<Character>[] = [];
  for (const [uid, name] of [
    [ALICE, 'Manami'],
    [BOB, 'Bolvyn'],
    [CAROL, 'Caius'],
  ]) {
    signInAs(uid);
    const c = await createActiveCharacter(characters, { name }, uid);
    await join(c, campaign.id);
    made.push({ ...c, campaignId: campaign.id });
  }
  const [alice, bob, carol] = made;
  return { cid: campaign.id, campaign, alice, bob, carol };
}

const BASE = {
  catalogId: 'iron-longsword',
  quantity: 1,
  equipped: false,
  acquiredBy: 'added',
  pricePaid: null,
  usesSpent: 0,
  charge: null,
  soul: null,
  customName: null,
  customEnchantment: null,
  brew: null,
};

/** Puts a document in an inventory whatever the rules say (items with a history). */
async function put(c: WithId<Character>, id: string, more: DocumentData = {}): Promise<void> {
  await (
    await rulesEnv()
  ).withSecurityRulesDisabled(async (ctx) => {
    await ctx
      .firestore()
      .doc(`characters/${c.id}/inventory/${id}`)
      .set({ ...BASE, addedAt: new Date('2026-12-01'), ...more });
  });
}

/** Everything in an inventory, markers left out, as stored (rules off). */
async function stored(c: WithId<Character>): Promise<Record<string, DocumentData>> {
  const found: Record<string, DocumentData> = {};
  await (
    await rulesEnv()
  ).withSecurityRulesDisabled(async (ctx) => {
    const s = await ctx.firestore().collection(`characters/${c.id}/inventory`).get();
    for (const d of s.docs) if (!('tradedTo' in d.data())) found[d.id] = d.data();
  });
  return found;
}

const whole = (...ids: string[]): TradePick[] => ids.map((itemId) => ({ itemId, quantity: 1 }));

async function offer(
  cid: string,
  from: WithId<Character>,
  to: WithId<Character>,
  picks: TradePick[],
  text = 'Things',
): Promise<WithId<Trade>> {
  signInAs(from.ownerId);
  await trades.offer(cid, actor(from), partner(to), picks, text);
  return tradeNow(cid, from, to);
}
async function counter(
  cid: string,
  t: WithId<Trade>,
  by: WithId<Character>,
  picks: TradePick[],
  text = 'Other things',
) {
  signInAs(by.ownerId);
  return trades.counter(cid, t, actor(by), picks, text);
}
const accept = (cid: string, t: WithId<Trade>, by: WithId<Character>) => {
  signInAs(by.ownerId);
  return trades.complete(cid, t, actor(by));
};
const tradeRef = async (cid: string, a: string, b: string) =>
  doc(await db(), 'campaigns', cid, 'trades', pairId(a, b));
async function tradeNow(cid: string, a: WithId<Character>, b: WithId<Character>) {
  const s = await getDoc(await tradeRef(cid, a.ownerId, b.ownerId));
  return { ...(s.data() as Trade), id: s.id };
}
const itemRef = async (c: WithId<Character>, id: string) =>
  doc(await db(), 'characters', c.id, 'inventory', id);

const quest: CustomItem = {
  ...blankCustomItem('other'),
  name: 'Sealed letter',
  weight: 0.1,
  price: 12,
  stats: { questItem: true, text: 'Meet me at Ald-ruhn.' },
} as CustomItem;
/** As large as custom items get: the most expensive to compare. */
const large = (n: number): CustomItem =>
  ({
    ...quest,
    name: `Large ${n}`,
    description: 'd'.repeat(2000),
    stats: { questItem: true, text: 't'.repeat(5000) },
  }) as CustomItem;

const SPELL = { spellId: 'firebite', magnitude: '1d6', duration: null };
const ENCHANTMENT = {
  kind: 'strikes',
  spells: [SPELL],
  fullCharge: 400,
  costPerUse: 40,
  saveDC: 14,
  spellAttack: 6,
};
/** Every kind of thing an item carries with it. */
const KINDS: Record<string, DocumentData> = {
  damaged: { durability: 40, acquiredBy: 'bought', pricePaid: 55 },
  broken: { durability: 0 },
  charged: { catalogId: 'iron-longsword', charge: 120 },
  spent: { usesSpent: 2 },
  gem: { catalogId: 'grand-soul-gem', soul: 300 },
  homemade: { customName: 'Ember', customEnchantment: ENCHANTMENT, charge: 280, durability: 9 },
  arrows: {
    catalogId: 'iron-arrow',
    quantity: 7,
    customName: 'Sparks',
    customEnchantment: ENCHANTMENT,
  },
  brew: {
    catalogId: 'brewed-potion',
    quantity: 3,
    customName: 'Grandmother’s',
    brew: {
      quality: 'Standard',
      poison: false,
      effects: [
        {
          effect: 'Restore Health',
          quality: 'Standard',
          strength: '3d6 + 2',
          durationRounds: null,
          harmful: false,
        },
      ],
    },
  },
  quest: { catalogId: 'custom-item', custom: quest },
  enchantedCustom: {
    catalogId: 'custom-item',
    custom: quest,
    customName: 'Letter of Sparks',
    customEnchantment: ENCHANTMENT,
    from: 'older-document',
  },
};

describe('completing a trade', () => {
  it('a gift: the item moves once, both Journals say everything, the party nothing', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword', { durability: 40 });
    const t = await offer(cid, alice, bob, whole('sword'), 'Iron Longsword (durability 40/100)');
    expect(t).toMatchObject({ status: 'offered', to: { name: null } });
    expect(Object.keys(await stored(alice))).toEqual(['sword']);
    await assertSucceeds(accept(cid, t, bob));
    expect(await stored(alice)).toEqual({});
    const got = await stored(bob);
    expect(Object.keys(got)).toEqual([receivedId(t.id, t.key, 'from', 0)]);
    expect(Object.values(got)[0]).toMatchObject({ catalogId: 'iron-longsword', durability: 40 });

    const id = tradeId(t.id, t.key);
    signInAs(BOB);
    const line = await getDoc(doc(await db(), 'characters', bob.id, 'log', id));
    expect(line.data()).toMatchObject({
      authorId: BOB,
      text: 'Bolvyn completed a trade with Manami',
      detail: 'Gave: nothing. Received: Iron Longsword (durability 40/100).',
    });
    const event = await getDoc(doc(await db(), 'campaigns', cid, 'journal', id));
    expect(event.data()).toMatchObject({
      event: 'trade',
      characterName: 'Manami',
      data: { withId: bob.id, withName: 'Bolvyn' },
    });
    expect(JSON.stringify(event.data())).not.toContain('Longsword');
    // The DM reads both Journals.
    signInAs(DM);
    const hers = await getDoc(doc(await db(), 'characters', alice.id, 'log', id));
    expect(hers.data()).toMatchObject({
      authorId: ALICE,
      characterName: 'Manami',
      detail: 'Gave: Iron Longsword (durability 40/100). Received: nothing.',
    });
  });

  it('every kind of item keeps everything, both ways', async () => {
    const { cid, alice, bob } = await party();
    for (const [name, data] of Object.entries(KINDS)) {
      await put(alice, `a-${name}`, data);
      await put(bob, `b-${name}`, data);
      const n = data['quantity'] ?? 1;
      const t = await offer(cid, alice, bob, [{ itemId: `a-${name}`, quantity: n }]);
      expect(await counter(cid, t, bob, [{ itemId: `b-${name}`, quantity: n }]), name).toBe('done');
      expect(await accept(cid, t, alice), name).toBe('done');
      const { addedAt: _a, from: _f, ...rest } = { ...BASE, ...data } as DocumentData;
      const expected = { ...rest, acquiredBy: 'added', pricePaid: null };
      for (const [who, side] of [
        [bob, 'from'],
        [alice, 'to'],
      ] as const) {
        const { addedAt, ...item } = (await stored(who))[receivedId(t.id, t.key, side, 0)];
        expect(item, name).toEqual(expected);
        expect(addedAt).toBeTruthy();
      }
    }
    expect(Object.keys(await stored(alice))).toHaveLength(Object.keys(KINDS).length);
    expect(Object.keys(await stored(bob))).toHaveLength(Object.keys(KINDS).length);
  });

  it('three large custom items on each side, at once (the most the rules allow)', async () => {
    const { cid, alice, bob } = await party();
    for (const n of [0, 1, 2]) {
      await put(alice, `a${n}`, { catalogId: 'custom-item', custom: large(n) });
      await put(bob, `b${n}`, { catalogId: 'custom-item', custom: large(n + 3) });
    }
    const t = await offer(cid, alice, bob, whole('a0', 'a1', 'a2'), 'x'.repeat(600));
    await assertSucceeds(counter(cid, t, bob, whole('b0', 'b1', 'b2'), 'y'.repeat(600)));
    await assertSucceeds(accept(cid, t, alice));
    const names = async (c: WithId<Character>) =>
      Object.values(await stored(c))
        .map((d) => d['custom'].name)
        .sort();
    expect(await names(alice)).toEqual(['Large 3', 'Large 4', 'Large 5']);
    expect(await names(bob)).toEqual(['Large 0', 'Large 1', 'Large 2']);
  });

  it('part of a stack is split off under new ids; what came from a trade splits again', async () => {
    const { cid, alice, bob, carol } = await party();
    await put(alice, 'arrows', {
      catalogId: 'iron-arrow',
      quantity: 20,
      acquiredBy: 'bought',
      pricePaid: 20,
    });
    await put(alice, 'custom', { catalogId: 'custom-item', custom: quest, quantity: 9 });
    const t = await offer(cid, alice, bob, [
      { itemId: 'arrows', quantity: 12 },
      { itemId: 'custom', quantity: 5 },
    ]);
    expect(t.gives.map((g) => g.itemId)).toEqual([
      expect.stringMatching(/^[A-Za-z0-9]{20}-1$/),
      expect.stringMatching(/^[A-Za-z0-9]{20}-1$/),
    ]);
    // Split, but all still hers.
    const quantities = async (c: WithId<Character>) =>
      Object.values(await stored(c))
        .map((d) => d['quantity'])
        .sort((a, b) => a - b);
    expect(await quantities(alice)).toEqual([4, 5, 8, 12]);
    await assertSucceeds(accept(cid, t, bob));
    expect(await quantities(alice)).toEqual([4, 8]);
    expect(await quantities(bob)).toEqual([5, 12]);

    // Bob passes parts of both on to Carol, and she part of that to Alice.
    let from = bob;
    for (const [to, count] of [
      [carol, 3],
      [alice, 2],
    ] as const) {
      signInAs(from.ownerId);
      const items = await inventoryOf(characters, from.id);
      const next = await offer(
        cid,
        from,
        to,
        items.map((i) => ({ itemId: i.id, quantity: count })),
      );
      expect(next.gives.every((g) => /^[A-Za-z0-9]{20}-1$/.test(g.itemId))).toBe(true);
      await assertSucceeds(accept(cid, next, to));
      from = to;
    }
    expect(await quantities(bob)).toEqual([2, 9]);
    expect(await quantities(carol)).toEqual([1, 1]);
    expect(await quantities(alice)).toEqual([2, 2, 4, 8]);
    // Plain and custom items show as one row again; a received custom item can be sold.
    signInAs(ALICE);
    expect((await rowOf(characters, alice.id, 'iron-arrow')).quantity).toBe(10);
    expect((await rowOf(characters, alice.id, 'custom-item')).quantity).toBe(6);
  });

  it('a stack that is partly used, or enchanted by a player, goes whole', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'hammers', { quantity: 3, usesSpent: 2 });
    await put(alice, 'sparks', KINDS['arrows']);
    for (const itemId of ['hammers', 'sparks'])
      await expect(offer(cid, alice, bob, [{ itemId, quantity: 1 }])).rejects.toThrow(/whole/);
    await assertSucceeds(offer(cid, alice, bob, [{ itemId: 'hammers', quantity: 3 }]));
  });

  it('a closed trade makes way for the next one, either way round', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'one');
    await put(bob, 'two');
    const first = await offer(cid, alice, bob, whole('one'));
    await accept(cid, first, bob);
    const second = await offer(cid, bob, alice, whole('two'));
    expect(second.key).not.toBe(first.key);
    // An answer to the old one doesn't count for the new one.
    expect(await accept(cid, first, alice)).toBe('closed');
    expect(Object.keys(await stored(bob))).toHaveLength(2);
    await assertSucceeds(accept(cid, second, alice));
    expect(Object.keys(await stored(alice))).toHaveLength(1);
  });
});

describe('twice, at once, and too late', () => {
  it('double clicks and two tabs move everything once', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    await put(bob, 'gem', KINDS['gem']);
    const t = await offer(cid, alice, bob, whole('sword'));
    signInAs(BOB);
    const picks = whole('gem');
    const added = await Promise.all([
      trades.counter(cid, t, actor(bob), picks, 'Gem'),
      trades.counter(cid, t, actor(bob), picks, 'Gem'),
    ]);
    expect(added.sort()).toEqual(['closed', 'done']);
    signInAs(ALICE);
    const tab1 = trades.complete(cid, t, actor(alice));
    signInAs(ALICE);
    const all = await Promise.all([tab1, trades.complete(cid, t, actor(alice))]);
    expect(all).toEqual(['done', 'done']);
    expect(Object.values(await stored(alice)).map((d) => d['soul'])).toEqual([300]);
    expect(Object.keys(await stored(bob))).toHaveLength(1);
    expect(await countAsAdmin(`campaigns/${cid}/journal`)).toBe(3 + 1);
  });

  it('both offering at once opens one trade', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    await put(bob, 'axe');
    signInAs(ALICE);
    const a = trades.offer(cid, actor(alice), partner(bob), whole('sword'), 'S');
    signInAs(BOB);
    const b = trades.offer(cid, actor(bob), partner(alice), whole('axe'), 'A');
    const results = await Promise.allSettled([a, b]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason.message).toBe(ALREADY_OPEN);
  });

  it('cancelling against accepting: one wins, nothing in between', async () => {
    const { cid, alice, bob } = await party();
    for (let round = 0; round < 4; round++) {
      await put(alice, `s${round}`);
      const before = Object.keys(await stored(bob)).length;
      const t = await offer(cid, alice, bob, whole(`s${round}`));
      signInAs(ALICE);
      const cancel = trades.close(cid, t, actor(alice), 'cancelled', 'Bob');
      signInAs(BOB);
      const [c, d] = await Promise.all([cancel, trades.complete(cid, t, actor(bob))]);
      expect([c, d].sort()).toEqual(['closed', 'done']);
      expect(Object.keys(await stored(bob)).length - before).toBe(d === 'done' ? 1 : 0);
      expect(`s${round}` in (await stored(alice))).toBe(d !== 'done');
    }
  });

  it('declining and cancelling move nothing and are logged', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    let t = await offer(cid, alice, bob, whole('sword'));
    signInAs(BOB);
    expect(await trades.close(cid, t, actor(bob), 'declined', 'Manami')).toBe('done');
    expect(await trades.close(cid, t, actor(bob), 'declined', 'Manami')).toBe('closed');
    expect(await accept(cid, t, bob)).toBe('closed');
    t = await offer(cid, alice, bob, whole('sword'));
    signInAs(ALICE);
    expect(await trades.close(cid, t, actor(alice), 'cancelled', 'Bob')).toBe('done');
    expect(await accept(cid, t, bob)).toBe('closed');
    expect(Object.keys(await stored(alice))).toEqual(['sword']);
    expect(await stored(bob)).toEqual({});
  });

  it('an item changed meanwhile stops the whole trade, whoever answers', async () => {
    const { cid, alice, bob } = await party();
    const changes: [string, (id: string) => Promise<void>][] = [
      ['dropped', async (id) => deleteDoc(await itemRef(alice, id))],
      ['used', async (id) => updateDoc(await itemRef(alice, id), { quantity: 3 })],
      ['damaged', async (id) => updateDoc(await itemRef(alice, id), { durability: 5 })],
      ['equipped', async (id) => updateDoc(await itemRef(alice, id), { equipped: true })],
      ['charge spent', async (id) => updateDoc(await itemRef(alice, id), { charge: 5 })],
    ];
    await put(bob, 'gem', KINDS['gem']);
    for (const [what, change] of changes) {
      for (const twoWay of [false, true]) {
        const id = `${what}-${twoWay}`.replace(' ', '');
        await put(alice, id, { quantity: 4 });
        await put(alice, `${id}-other`);
        const t = await offer(cid, alice, bob, [
          { itemId: id, quantity: 4 },
          { itemId: `${id}-other`, quantity: 1 },
        ]);
        if (twoWay) await counter(cid, t, bob, whole('gem'));
        signInAs(ALICE);
        await change(id);
        const before = [await stored(alice), await stored(bob)];
        await expect(accept(cid, t, twoWay ? alice : bob), what).rejects.toThrow(
          twoWay ? OWN_ITEM_CHANGED : ITEM_CHANGED,
        );
        expect([await stored(alice), await stored(bob)], what).toEqual(before);
        signInAs(ALICE);
        await trades.close(cid, t, actor(alice), 'cancelled', 'Bob');
      }
    }
  });

  it('refuses equipped, poisoned and fading items, a fourth one, and the same one twice', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'worn', { equipped: true });
    await put(alice, 'fading', {
      customName: 'Scroll',
      customEnchantment: { ...ENCHANTMENT, kind: 'scroll' },
      fades: true,
    });
    for (const id of ['a', 'b', 'c', 'd', 'coated']) await put(alice, id);
    // Some still out to be picked up.
    await put(alice, 'shot', { catalogId: 'iron-arrow', quantity: 5, shot: 2 });
    signInAs(ALICE);
    await updateDoc(doc(await db(), 'characters', alice.id), {
      weaponPoisons: { coated: { name: 'P', effects: [], dc: 10 } },
      updatedAt: serverTimestamp(),
    });
    for (const id of ['worn', 'fading', 'coated', 'shot', 'missing'])
      await assertFails(offer(cid, alice, bob, whole(id)).catch(asDenied));
    await expect(offer(cid, alice, bob, whole('a', 'b', 'c', 'd'))).rejects.toThrow(/At most 3/);
    await assertFails(offer(cid, alice, bob, whole('a', 'a')));
  });
});

/** The app's own refusal counts as refused too. */
const asDenied = (error: unknown): never => {
  throw Object.assign(new Error('permission-denied'), { code: 'permission-denied', cause: error });
};

describe('stale writes after a trade', () => {
  it('selling, dropping, using the last one and a long rest say the item is gone', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    await put(alice, 'fading', {
      customName: 'Scroll',
      customEnchantment: { ...ENCHANTMENT, kind: 'scroll' },
      fades: true,
    });
    signInAs(ALICE);
    // Another tab read the inventory before the trade.
    const stale = (await inventoryOf(characters, alice.id)).filter((i) => i.id === 'sword');
    const scroll = (await inventoryOf(characters, alice.id)).filter((i) => i.id === 'fading');
    const t = await offer(cid, alice, bob, whole('sword'));
    await accept(cid, t, bob);
    signInAs(ALICE);
    await deleteDoc(await itemRef(alice, 'fading'));
    const line = { kind: 'item', text: 'x', detail: null, flag: null } as const;
    const attempts = {
      sell: sell({
        entry: entry('iron-longsword'),
        docs: stale,
        price: 50,
        count: 1,
        gold: alice.gold,
        characterName: alice.name,
        bonus: null,
      }),
      drop: drop('Iron Longsword', stale, 1),
      drinkLast: { commit: { remove: ['sword'], log: line } },
      longRest: longRestCharges(scroll, (i) => fullCatalog.get(i.catalogId), false)!,
      damage: { commit: { update: [{ id: 'sword', change: { durability: 3 } }], log: line } },
    };
    for (const [what, attempt] of Object.entries(attempts)) {
      const error = await commit(characters, alice, attempt).catch((e: unknown) => e);
      expect(writeErrorMessage(error), what).toBe(ITEM_GONE_MESSAGE);
    }
    const error = await characters.setEquipped(alice.id, 'sword', true).catch((e: unknown) => e);
    expect(writeErrorMessage(error)).toBe(ITEM_GONE_MESSAGE);
    expect((await readCharacter(characters, alice.id)).gold).toBe(alice.gold);
    expect(await stored(alice)).toEqual({});
  });

  it('a stack split for a trade can’t be brought back by an old quantity', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'arrows', { catalogId: 'iron-arrow', quantity: 5 });
    await accept(cid, await offer(cid, alice, bob, [{ itemId: 'arrows', quantity: 2 }]), bob);
    signInAs(ALICE);
    await assertFails(updateDoc(await itemRef(alice, 'arrows'), { quantity: 3 }).catch(asDenied));
    expect(Object.values(await stored(alice)).map((d) => d['quantity'])).toEqual([3]);
  });

  it('deleting a character can be retried after a trade, and when half done', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    await put(alice, 'other');
    await accept(cid, await offer(cid, alice, bob, whole('sword')), bob);
    signInAs(ALICE);
    await campaigns.leave({ ...alice, campaignId: cid }, null);
    // The marker can't be deleted while playing.
    await assertFails(deleteDoc(await itemRef(alice, 'sword')));
    await updateDoc(doc(await db(), 'characters', alice.id), {
      status: 'deleting',
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(deleteDoc(await itemRef(alice, 'other')));
    await assertSucceeds(deleteDoc(await itemRef(alice, 'other')));
    await assertSucceeds(
      characters.deleteCharacter({ ...alice, status: 'deleting', campaignId: null }),
    );
    expect(await countAsAdmin(`characters/${alice.id}/inventory`)).toBe(0);
    expect(Object.keys(await stored(bob))).toHaveLength(1);
  });
});

describe('leaving, removing, deleting', () => {
  it('cancels open trades and leaves every item where it was', async () => {
    for (const how of ['leave', 'remove', 'deleteCharacter', 'deleteCampaign'] as const) {
      await resetDatabase();
      const { cid, alice, bob, carol } = await party();
      await put(alice, 'sword');
      await put(bob, 'gem', KINDS['gem']);
      const t = await offer(cid, alice, bob, whole('sword'));
      await counter(cid, t, bob, whole('gem'));
      const other = await offer(cid, carol, bob, (await put(carol, 'axe'), whole('axe')));
      signInAs(how === 'remove' || how === 'deleteCampaign' ? DM : BOB);
      if (how === 'leave') await campaigns.leave({ ...bob, campaignId: cid }, null);
      if (how === 'deleteCharacter') await characters.deleteCharacter({ ...bob, campaignId: cid });
      if (how === 'remove')
        await campaigns.removeMember((await campaigns.get(cid))!, BOB, 'removed');
      if (how === 'deleteCampaign') await campaigns.deleteCampaign(cid);
      if (how === 'deleteCampaign') expect(await countAsAdmin(`campaigns/${cid}/trades`)).toBe(0);
      else {
        signInAs(ALICE);
        expect((await tradeNow(cid, alice, bob)).status, how).toBe('cancelled');
        expect(await accept(cid, t, alice)).toBe('closed');
        signInAs(CAROL);
        expect((await tradeNow(cid, carol, bob)).key).toBe(other.key);
        expect((await tradeNow(cid, carol, bob)).status).toBe('cancelled');
      }
      expect(Object.keys(await stored(alice))).toEqual(['sword']);
      if (how !== 'deleteCharacter') expect(Object.keys(await stored(bob))).toEqual(['gem']);
    }
  });

  it('nothing completes once the campaign is being deleted', async () => {
    const { cid, alice, bob, campaign } = await party();
    await put(alice, 'sword');
    const t = await offer(cid, alice, bob, whole('sword'));
    signInAs(DM);
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', cid), {
      status: 'deleting',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(await db(), 'joinCodes', campaign.joinCode));
    await batch.commit();
    await expect(accept(cid, t, bob)).rejects.toThrow();
    expect(Object.keys(await stored(alice))).toEqual(['sword']);
  });
});

describe('who sees and changes what', () => {
  it('only the two players and the DM read a trade, never each other’s inventory', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword');
    await put(alice, 'secret');
    await offer(cid, alice, bob, whole('sword'));
    const mine = async (uid: string) =>
      getDocs(
        query(
          collection(await db(), 'campaigns', cid, 'trades'),
          where('players', 'array-contains', uid),
        ),
      );
    for (const uid of [ALICE, BOB]) {
      signInAs(uid);
      expect((await mine(uid)).size).toBe(1);
      await assertFails(getDocs(collection(await db(), 'campaigns', cid, 'trades')));
    }
    signInAs(BOB);
    await assertFails(getDoc(await itemRef(alice, 'sword')));
    await assertFails(getDocs(collection(await db(), 'characters', alice.id, 'inventory')));
    signInAs(DM);
    await assertSucceeds(getDocs(collection(await db(), 'campaigns', cid, 'trades')));
    for (const [uid, verified] of [
      [CAROL, true],
      [MALLORY, true],
      [BOB, false],
    ] as const) {
      signInAs(uid, verified);
      await assertFails(getDoc(await tradeRef(cid, ALICE, BOB)));
      await assertFails(mine(ALICE));
    }
  });

  it('only members of the same campaign trade, in their own name', async () => {
    const { cid, alice, bob, carol } = await party();
    await put(alice, 'sword');
    signInAs(MALLORY);
    const outsider = await createActiveCharacter(characters, {}, MALLORY);
    await put(outsider, 'junk');
    await assertFails(offer(cid, outsider, bob, whole('junk')));
    await assertFails(offer(cid, alice, outsider, whole('sword')).catch(asDenied));
    const t = await offer(cid, alice, bob, whole('sword'));
    signInAs(CAROL);
    for (const status of ['completed', 'cancelled', 'declined', 'countered'])
      await assertFails(
        updateDoc(await tradeRef(cid, ALICE, BOB), {
          status,
          closedBy: CAROL,
          updatedAt: serverTimestamp(),
        }),
      );
    // The DM can't answer for them, or cancel while both stay.
    signInAs(DM);
    for (const status of ['cancelled', 'completed'])
      await assertFails(
        updateDoc(await tradeRef(cid, ALICE, BOB), {
          status,
          closedBy: DM,
          updatedAt: serverTimestamp(),
        }),
      );
    await assertFails(deleteDoc(await tradeRef(cid, ALICE, BOB)));
    // Not the offering player's turn.
    expect(await accept(cid, t, alice)).toBe('closed');
    expect(carol.id).toBeTruthy();
  });

  it('an offer must show the item exactly as it is', async () => {
    const { cid, alice, bob } = await party();
    await put(alice, 'sword', { durability: 5 });
    const t = await offer(cid, alice, bob, whole('sword'));
    signInAs(ALICE);
    await trades.close(cid, t, actor(alice), 'cancelled', 'Bob');
    const { id: _id, ...valid } = t;
    const again = (change: Record<string, unknown>) => ({
      ...valid,
      key: 'k'.repeat(20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...change,
    });
    const ref = await tradeRef(cid, ALICE, BOB);
    const item = valid.gives[0].item;
    for (const bad of [
      { key: valid.key },
      { gives: [{ itemId: 'sword', item: { ...item, durability: 100 } }] },
      { gives: [{ itemId: 'sword', item: { ...item, quantity: 9 } }] },
      { gives: [{ itemId: 'other', item }] },
      { gives: [] },
      { status: 'countered' },
      { from: { ...valid.from, name: 'Bolvyn' } },
      { to: { ...valid.to, characterId: 'other' } },
      { to: { ...valid.to, name: 'Bolvyn' } },
      { players: [ALICE, MALLORY] },
      { givesText: 'x'.repeat(601) },
      { extra: 1 },
    ])
      await assertFails(setDoc(ref, again(bad)));
    await assertSucceeds(setDoc(ref, again({})));
  });
});

/** What a modified app could send for the last step: the honest batch, with parts changed. */
describe('the last step, with parts left out or changed', () => {
  type Part = 'trade' | 'given' | 'back' | 'markerA' | 'markerB' | 'logs' | 'event';

  async function ready() {
    const p = await party();
    await put(p.alice, 'sword', { catalogId: 'custom-item', custom: quest });
    await put(p.alice, 'secret');
    await put(p.bob, 'gem', { catalogId: 'custom-item', custom: large(1) });
    const t = await offer(p.cid, p.alice, p.bob, whole('sword'), 'Letter');
    await counter(p.cid, t, p.bob, whole('gem'), 'Large');
    const now = await tradeNow(p.cid, p.alice, p.bob);

    /** Alice's last step; `skip` parts are left out, `change` replaces a part's data. */
    const send = async (skip: Part[] = [], change: Partial<Record<Part, DocumentData>> = {}) => {
      signInAs(ALICE);
      const d = await db();
      const batch = writeBatch(d);
      const at = serverTimestamp();
      const a0 = receivedId(now.id, now.key, 'from', 0);
      const b0 = receivedId(now.id, now.key, 'to', 0);
      const own = { equipped: false, acquiredBy: 'added', pricePaid: null, addedAt: at };
      if (!skip.includes('trade'))
        batch.update(doc(d, 'campaigns', p.cid, 'trades', now.id), {
          status: 'completed',
          closedBy: ALICE,
          updatedAt: at,
          ...change.trade,
        });
      if (!skip.includes('given'))
        batch.set(await itemRef(p.bob, a0), { ...now.gives[0].item, ...own, ...change.given });
      if (!skip.includes('back'))
        batch.set(await itemRef(p.alice, b0), { ...now.returns[0].item, ...own, ...change.back });
      if (!skip.includes('markerA'))
        batch.set(await itemRef(p.alice, 'sword'), {
          tradedTo: a0,
          tradedAt: at,
          ...change.markerA,
        });
      if (!skip.includes('markerB'))
        batch.set(await itemRef(p.bob, 'gem'), { tradedTo: b0, tradedAt: at, ...change.markerB });
      if (!skip.includes('logs'))
        batch.set(doc(d, 'characters', p.bob.id, 'log', tradeId(now.id, now.key)), {
          authorId: BOB,
          characterId: p.bob.id,
          characterName: 'Bolvyn',
          kind: 'item',
          text: 'Bolvyn completed a trade with Manami',
          detail: 'Gave: Large. Received: Letter.',
          flag: null,
          createdAt: at,
          ...change.logs,
        });
      if (!skip.includes('event'))
        batch.set(doc(d, 'campaigns', p.cid, 'journal', tradeId(now.id, now.key)), {
          type: 'event',
          secret: false,
          event: 'trade',
          characterId: p.alice.id,
          characterName: 'Manami',
          data: { withId: p.bob.id, withName: 'Bolvyn' },
          createdAt: at,
          ...change.event,
        });
      await batch.commit();
    };
    return { ...p, now, send };
  }

  it('is refused as a whole when any part is missing or different', async () => {
    const { alice, bob, send } = await ready();
    const before = [await stored(alice), await stored(bob)];
    for (const part of ['trade', 'given', 'back', 'markerA', 'markerB'] as const)
      await assertFails(send([part]));
    // Taking without giving, in every combination.
    await assertFails(send(['given', 'markerA']));
    await assertFails(send(['trade', 'given', 'markerA', 'logs', 'event']));
    await assertFails(send(['trade', 'given', 'back', 'markerA', 'logs', 'event']));
    for (const [part, bad] of [
      ['given', { quantity: 2 }],
      ['given', { custom: { ...quest, price: 9999 } }],
      ['back', { quantity: 50 }],
      ['back', { equipped: true }],
      ['back', { from: 'x' }],
      ['back', { extra: 1 }],
      ['markerA', { extra: 1 }],
      ['markerB', { catalogId: 'iron-longsword' }],
      ['logs', { text: 'Bolvyn gave everything away' }],
      ['logs', { detail: 'Gave: nothing. Received: nothing.' }],
      ['logs', { authorId: ALICE }],
      ['event', { data: { withId: 'x', withName: 'Someone' } }],
      ['event', { data: { withId: bob.id, withName: 'Bolvyn', items: 'Letter' } }],
      ['trade', { status: 'completed', gives: [] }],
      ['trade', { givesText: 'Other' }],
    ] as const)
      await assertFails(send([], { [part]: bad }));
    expect([await stored(alice), await stored(bob)]).toEqual(before);
    // The honest one passes, once.
    await assertSucceeds(send());
    await assertFails(send());
    expect(Object.keys(await stored(bob))).toHaveLength(1);
  });

  it('an item already gone can’t be created from nothing', async () => {
    const { bob, alice, send } = await ready();
    signInAs(BOB);
    await deleteDoc(await itemRef(bob, 'gem'));
    await assertFails(send());
    await assertFails(send(['markerB']));
    expect(Object.keys(await stored(alice)).sort()).toEqual(['secret', 'sword']);
  });

  it('nothing else in the other inventory or Journal can be touched', async () => {
    const { alice, bob, now, cid } = await ready();
    await accept(cid, now, alice);
    signInAs(BOB);
    const d = await db();
    const marker = {
      tradedTo: receivedId(now.id, now.key, 'from', 0),
      tradedAt: serverTimestamp(),
    };
    await assertFails(setDoc(await itemRef(alice, 'secret'), marker));
    await assertFails(deleteDoc(await itemRef(alice, 'secret')));
    await assertFails(updateDoc(await itemRef(alice, 'secret'), { quantity: 1, equipped: true }));
    await assertFails(setDoc(await itemRef(alice, 'x'), { ...BASE, addedAt: serverTimestamp() }));
    // Ids of received items can't be used for anything else, not even one's own.
    for (const slot of [0, 1, 2])
      await assertFails(
        setDoc(await itemRef(bob, receivedId(now.id, now.key, 'from', slot)), {
          ...BASE,
          addedAt: serverTimestamp(),
        }),
      );
    await assertFails(
      setDoc(doc(d, 'characters', alice.id, 'log', `trade~${now.id}~${'z'.repeat(20)}`), {
        authorId: ALICE,
        characterId: alice.id,
        characterName: 'Manami',
        kind: 'item',
        text: 'x',
        detail: null,
        flag: null,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('a split of a custom stack must add up', async () => {
    const { alice } = await party();
    await put(alice, 'stack', { catalogId: 'custom-item', custom: quest, quantity: 5 });
    signInAs(ALICE);
    const split = async (one: number, two: number, remove = true, from2 = 'stack') => {
      const batch = writeBatch(await db());
      const half = (quantity: number, from: string) => ({
        ...BASE,
        catalogId: 'custom-item',
        custom: quest,
        quantity,
        from,
        addedAt: serverTimestamp(),
      });
      const stem = 'S'.repeat(20);
      batch.set(await itemRef(alice, `${stem}-1`), half(one, 'stack'));
      if (two) batch.set(await itemRef(alice, `${stem}-2`), half(two, from2));
      if (remove) batch.delete(await itemRef(alice, 'stack'));
      await batch.commit();
    };
    await assertFails(split(5, 5));
    await assertFails(split(2, 3, false));
    await assertFails(split(5, 0));
    await assertFails(split(2, 3, true, 'other'));
    await assertSucceeds(split(2, 3));
  });
});

it('a custom item offered by the DM can be traded on, in part, and sold', async () => {
  const { cid, alice, bob, carol } = await party();
  const custom = {
    ...quest,
    name: 'Moth wing',
    stats: { questItem: false, text: '' },
  } as CustomItem;
  signInAs(DM);
  await offers.create(
    cid,
    newOffers({
      gift: { entry: customItemEntry(custom, 'x', { catalog: fullCatalog, spellsById }), custom },
      quantity: 6,
      message: '',
      playerId: ALICE,
      member: { characterId: alice.id },
      characterName: alice.name,
    }),
  );
  const [o] = (await getDocs(collection(await db(), 'campaigns', cid, 'offers'))).docs;
  signInAs(ALICE);
  await offers.accept(cid, o.id);
  let holder = alice;
  for (const [to, n] of [
    [bob, 5],
    [carol, 4],
  ] as const) {
    signInAs(holder.ownerId);
    const row = await rowOf(characters, holder.id, 'Moth wing');
    await accept(cid, await offer(cid, holder, to, picksFrom(row.docs, n)), to);
    holder = to;
  }
  const items = await inventoryOf(characters, carol.id);
  expect(items).toMatchObject([{ quantity: 4, custom: { name: 'Moth wing' } }]);
  await commit(
    characters,
    await readCharacter(characters, carol.id),
    sell({
      entry: catalogFor(items).get(`custom:${items[0].id}`)!,
      docs: items,
      price: 6,
      count: 4,
      gold: carol.gold,
      characterName: 'Caius',
      bonus: null,
    }),
  );
  expect(await stored(carol)).toEqual({});
});
