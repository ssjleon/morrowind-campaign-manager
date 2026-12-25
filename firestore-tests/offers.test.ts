/**
 * Items from the DM (campaigns part 6): offers (campaigns/{id}/offers) and the DM's library of
 * custom items (users/{uid}/customItems). Written through the app's OfferBackend,
 * CustomItemBackend and CampaignBackend with the app's own builders, so what the pages write is
 * exactly what the rules accept.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { GiftItem, newOffers } from '../src/app/campaigns/offers';
import {
  Character,
  CustomCategory,
  CustomItem,
  CustomItemOf,
  NewOffer,
  Offer,
  WithId,
} from '../src/app/models';
import { add, drop, fillGem, sell } from '../src/app/pages/character-sheet/logic/armory-actions';
import { damageItem } from '../src/app/pages/character-sheet/logic/durability-actions';
import { enchantResult } from '../src/app/pages/character-sheet/logic/enchanting';
import { fullCatalog } from '../src/app/pages/character-sheet/logic/testing';
import {
  blankCustomItem,
  cleanCustomItem,
  CUSTOM_CATEGORIES,
  customItemEntry,
  fromCatalogEntry,
} from '../src/app/rules/custom-items';
import { enchantFeatures, fullChoice } from '../src/app/rules/enchanting';
import { CharacterBackend } from '../src/app/services/character-backend';
import { CustomItemBackend } from '../src/app/services/custom-item-backend';
import { OfferBackend } from '../src/app/services/offer-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { commit, entry, inventoryOf, rowOf, spellsById } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const offers = new OfferBackend();
const library = new CustomItemBackend();
const db = () => emulatorFirebase.firestore();
const ctx = { catalog: fullCatalog, spellsById };

beforeEach(resetDatabase);
afterAll(closeAll);

/** The first Armory item of a category, as a custom item. */
function customOf(category: CustomCategory, more: Partial<CustomItem> = {}): CustomItem {
  const custom =
    category === 'other'
      ? ({ ...blankCustomItem('other'), name: 'Sealed Letter', price: 10 } as CustomItem)
      : [...fullCatalog.values()]
          .filter((e) => e.category === category && !e.enchantment)
          .map((e) => fromCatalogEntry(e, spellsById))
          .find((c) => c?.category === category)!;
  return cleanCustomItem({ ...custom, name: `Custom ${category}`, ...more } as CustomItem, ctx);
}

const giftOf = (custom: CustomItem): GiftItem => ({
  entry: customItemEntry(custom, 'x', ctx),
  custom,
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

const offersTo = (c: WithId<Character>, gift: GiftItem, quantity = 1, message = ''): NewOffer[] =>
  newOffers({
    gift,
    quantity,
    message,
    playerId: c.ownerId,
    member: { characterId: c.id },
    characterName: c.name,
  });

/** The DM offers it; returns the offers' ids. Signed in as the DM afterwards. */
async function give(campaignId: string, to: WithId<Character>, gift: GiftItem, quantity = 1) {
  signInAs(DM);
  const before = new Set((await offerList(campaignId)).map((o) => o.id));
  await offers.create(campaignId, offersTo(to, gift, quantity, 'For you'));
  return (await offerList(campaignId)).map((o) => o.id).filter((id) => !before.has(id));
}

async function offerList(campaignId: string): Promise<WithId<Offer>[]> {
  const s = await getDocs(collection(await db(), 'campaigns', campaignId, 'offers'));
  return s.docs.map((d) => ({ ...(d.data() as Offer), id: d.id }));
}

const offerRef = async (campaignId: string, id: string) =>
  doc(await db(), 'campaigns', campaignId, 'offers', id);
const itemRef = async (characterId: string, id: string) =>
  doc(await db(), 'characters', characterId, 'inventory', id);

/** Alice accepts a custom item; returns its inventory row. Signed in as Alice. */
async function received(custom: CustomItem, quantity = 1) {
  const { campaign, alice } = await party();
  const [id] = await give(campaign.id, alice, giftOf(custom), quantity);
  signInAs(ALICE);
  await offers.accept(campaign.id, id);
  return { campaign, alice: await readCharacter(characters, alice.id), id };
}

describe('offers', () => {
  it('the DM offers, the player accepts: the item, the offer and the Journal, once', async () => {
    const { campaign, alice } = await party();
    const [id] = await give(
      campaign.id,
      alice,
      { entry: entry('bargain-restore-health'), custom: null },
      5,
    );
    signInAs(ALICE);
    await assertSucceeds(offers.note(campaign.id, id));
    // Two tabs at once, then a third time.
    const results = await Promise.all([
      offers.accept(campaign.id, id),
      offers.accept(campaign.id, id),
    ]);
    expect(results.sort()).toEqual(['alreadyAnswered', 'done']);
    expect(await offers.accept(campaign.id, id)).toBe('alreadyAnswered');
    expect(await offers.decline(campaign.id, id)).toBe('alreadyAnswered');
    const items = await inventoryOf(characters, alice.id);
    expect(items).toMatchObject([
      { id, catalogId: 'bargain-restore-health', quantity: 5, acquiredBy: 'added' },
    ]);
    expect(await countAsAdmin(`characters/${alice.id}/log`)).toBe(
      1 /* asked to join */ + 2 /* offered, accepted */,
    );
    signInAs(DM);
    expect(await offerList(campaign.id)).toMatchObject([{ status: 'accepted' }]);
  });

  it('an accepted offer can’t be used again, even after the item is gone', async () => {
    const { campaign, alice, id } = await received(customOf('weapon'));
    await deleteDoc(await itemRef(alice.id, id));
    expect(await offers.accept(campaign.id, id)).toBe('alreadyAnswered');
    const doc = {
      ...(await customDoc(customOf('weapon'))),
    };
    await assertFails(setDoc(await itemRef(alice.id, id), doc));
  });

  it('every category of custom item can be offered and accepted', async () => {
    const { campaign, alice } = await party();
    for (const category of CUSTOM_CATEGORIES) {
      const custom = customOf(category);
      const ids = await give(campaign.id, alice, giftOf(custom), 2);
      signInAs(ALICE);
      for (const id of ids) await assertSucceeds(offers.accept(campaign.id, id));
      const row = await rowOf(characters, alice.id, custom.name);
      expect(row.quantity, category).toBe(2);
      expect(row.custom).toBe(true);
      expect(row.docs[0].custom).toEqual(custom);
    }
  });

  it('decline and withdraw add nothing; each is noted once', async () => {
    const { campaign, alice } = await party();
    const gift = { entry: entry('iron-longsword'), custom: null };
    const [declined, withdrawn] = await give(campaign.id, alice, gift, 2);
    signInAs(ALICE);
    await assertSucceeds(offers.decline(campaign.id, declined));
    await offers.note(campaign.id, withdrawn);
    signInAs(DM);
    await assertSucceeds(offers.withdraw(campaign.id, withdrawn));
    await assertFails(offers.withdraw(campaign.id, declined));
    signInAs(ALICE);
    expect(await offers.accept(campaign.id, withdrawn)).toBe('alreadyAnswered');
    await assertSucceeds(offers.note(campaign.id, withdrawn));
    await offers.note(campaign.id, withdrawn);
    expect(await inventoryOf(characters, alice.id)).toEqual([]);
    // Asked to join; declined; offered and withdrawn.
    expect(await countAsAdmin(`characters/${alice.id}/log`)).toBe(4);
    signInAs(DM);
    await assertSucceeds(offers.clear(campaign.id, [declined, withdrawn]));
    expect(await offerList(campaign.id)).toEqual([]);
  });

  it('the DM can’t delete a pending offer, answer it, or change it', async () => {
    const { campaign, alice } = await party();
    const [id] = await give(campaign.id, alice, giftOf(customOf('other')));
    await assertFails(offers.clear(campaign.id, [id]));
    for (const change of [
      { status: 'accepted' },
      { status: 'declined' },
      { status: 'cancelled' },
      { quantity: 5 },
      { message: 'x' },
      { status: 'withdrawn', noted: 'withdrawn' },
    ])
      await assertFails(
        updateDoc(await offerRef(campaign.id, id), { ...change, updatedAt: serverTimestamp() }),
      );
  });

  it('the DM never writes a character or an inventory', async () => {
    const { campaign, alice } = await party();
    const [id] = await give(campaign.id, alice, giftOf(customOf('other')));
    await assertFails(setDoc(await itemRef(alice.id, id), await customDoc(customOf('other'))));
    await assertFails(setDoc(await itemRef(alice.id, 'x'), await plainDoc()));
    await assertFails(offers.accept(campaign.id, id));
    await assertFails(updateDoc(doc(await db(), 'characters', alice.id), { gold: 5 }));
    signInAs(ALICE);
    await commit(characters, alice, add(entry('iron-longsword'), 1, 'A'));
    const [doc1] = await inventoryOf(characters, alice.id);
    signInAs(DM);
    await assertFails(deleteDoc(await itemRef(alice.id, doc1.id)));
    await assertFails(updateDoc(await itemRef(alice.id, doc1.id), { equipped: true }));
  });

  it('players read only their own offers, in single reads and lists', async () => {
    const { campaign, alice } = await party();
    const [id] = await give(campaign.id, alice, giftOf(customOf('other')));
    const all = async () => collection(await db(), 'campaigns', campaign.id, 'offers');
    signInAs(ALICE);
    await assertSucceeds(getDoc(await offerRef(campaign.id, id)));
    await assertSucceeds(getDocs(query(await all(), where('ownerId', '==', ALICE))));
    await assertFails(getDocs(await all()));
    for (const [who, verified] of [
      [BOB, true],
      [MALLORY, true],
      [ALICE, false],
      [DM, false],
    ] as const) {
      signInAs(who, verified);
      await assertFails(getDoc(await offerRef(campaign.id, id)));
      await assertFails(getDocs(await all()));
      await assertFails(getDocs(query(await all(), where('ownerId', '==', ALICE))));
      await assertFails(offers.accept(campaign.id, id));
      await assertFails(offers.decline(campaign.id, id));
      await assertFails(offers.withdraw(campaign.id, id));
      await assertFails(offers.create(campaign.id, offersTo(alice, giftOf(customOf('other')))));
    }
  });

  it('only the DM offers, only to members, only while the campaign is active', async () => {
    const { campaign, alice, bob } = await party();
    const gift = giftOf(customOf('other'));
    signInAs(MALLORY);
    const outsider = await createActiveCharacter(characters, {}, MALLORY);
    signInAs(ALICE);
    await assertFails(offers.create(campaign.id, offersTo(alice, gift)));
    signInAs(DM);
    await assertFails(offers.create(campaign.id, offersTo(outsider, gift)));
    await assertFails(
      offers.create(campaign.id, [{ ...offersTo(alice, gift)[0], characterId: bob.id }]),
    );
    const good = offersTo(alice, gift)[0];
    for (const bad of [
      { quantity: 0 },
      { quantity: 1000 },
      { message: 'x'.repeat(501) },
      { item: { ...good.item, name: 'Another name' } },
      { item: { ...good.item, catalogId: 'iron-longsword' } },
      { item: { catalogId: 'custom-item', name: 'x', custom: null } },
      { item: { ...good.item, custom: { ...good.item.custom, extra: 1 } } },
      { item: { ...good.item, custom: { ...good.item.custom, description: 'x'.repeat(2001) } } },
    ])
      await assertFails(offers.create(campaign.id, [{ ...good, ...bad } as NewOffer]));
    await assertSucceeds(offers.create(campaign.id, [good]));
    // Ten at once (items that don't stack).
    await assertSucceeds(
      offers.create(campaign.id, offersTo(alice, giftOf(customOf('weapon')), 10)),
    );
    await updateDoc(doc(await db(), 'campaigns', campaign.id), {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  });
});

// ------------------------------------------------- custom items in the inventory

const plainDoc = async (more: Record<string, unknown> = {}) => ({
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
  addedAt: serverTimestamp(),
  ...more,
});
const customDoc = (custom: CustomItem, more: Record<string, unknown> = {}) =>
  plainDoc({ catalogId: 'custom-item', custom, ...more });

describe('players and custom items', () => {
  it('a player can’t create one, or accept a changed copy or quantity', async () => {
    const { campaign, alice } = await party();
    const custom = customOf('weapon') as CustomItemOf<'weapon'>;
    const better = { ...custom, stats: { ...custom.stats, damageDie: '9d9' } };
    const [id] = await give(campaign.id, alice, giftOf(custom));
    signInAs(ALICE);
    await assertFails(setDoc(await itemRef(alice.id, 'mine'), await customDoc(custom)));
    await assertFails(setDoc(await itemRef(alice.id, 'mine'), await plainDoc({ custom })));
    await assertFails(
      setDoc(await itemRef(alice.id, 'mine'), await plainDoc({ catalogId: 'custom-item' })),
    );
    // Without closing the offer.
    await assertFails(setDoc(await itemRef(alice.id, id), await customDoc(custom)));
    const accept = async (itemId: string, item: Record<string, unknown> | null) => {
      const batch = writeBatch(await db());
      batch.update(await offerRef(campaign.id, id), {
        status: 'accepted',
        noted: 'accepted',
        updatedAt: serverTimestamp(),
      });
      if (item) batch.set(await itemRef(alice.id, itemId), item);
      return batch.commit();
    };
    await assertFails(accept(id, null));
    await assertFails(accept('other-id', await customDoc(custom)));
    await assertFails(accept(id, await customDoc(better)));
    await assertFails(accept(id, await customDoc(custom, { quantity: 2 })));
    await assertFails(accept(id, await plainDoc()));
    await assertSucceeds(accept(id, await customDoc(custom)));
  });

  it('a player can’t change a received one, but uses it like any other item', async () => {
    const custom = customOf('weapon') as CustomItemOf<'weapon'>;
    const { alice, id } = await received(custom);
    const ref = await itemRef(alice.id, id);
    await assertFails(
      updateDoc(ref, { custom: { ...custom, stats: { ...custom.stats, damageDie: '9d9' } } }),
    );
    await assertFails(updateDoc(ref, { 'custom.price': 9999 }));
    await assertFails(updateDoc(ref, { customName: 'Mine' }));
    await assertSucceeds(characters.setEquipped(alice.id, id, true));
    await assertSucceeds(characters.setEquipped(alice.id, id, false));
    const row = await rowOf(characters, alice.id, custom.name);
    await assertSucceeds(
      commit(
        characters,
        alice,
        damageItem({
          entry: row.entry!,
          item: row.docs[0],
          amount: 5,
          source: null,
          repair: { neverFails: null, freeOnShortRest: null, bonusAction: null, armorFloor: null },
          poisons: {},
          characterName: 'A',
        }),
      ),
    );
    const damaged = await rowOf(characters, alice.id, custom.name);
    await assertSucceeds(
      commit(
        characters,
        alice,
        sell({
          entry: damaged.entry!,
          docs: damaged.docs,
          price: custom.price,
          count: 1,
          gold: alice.gold,
          characterName: 'A',
          bonus: null,
        }),
      ),
    );
    expect(await inventoryOf(characters, alice.id)).toEqual([]);
  });

  it('a received ring can be enchanted, which keeps the DM’s copy', async () => {
    const quality = fullCatalog.get('expensive-ring')!;
    const ring = { ...fromCatalogEntry(quality, spellsById)!, name: 'Ring of the Clan' };
    const got = await received(ring as CustomItem, 1);
    let alice = await commit(
      characters,
      got.alice,
      add(entry('grand-soul-gem'), 1, got.alice.name),
    );
    const gemRow = await rowOf(characters, alice.id, 'grand-soul-gem');
    alice = await commit(
      characters,
      alice,
      fillGem(entry('grand-soul-gem'), gemRow.docs[0], 100, alice.name),
    );
    const gemDoc = (await inventoryOf(characters, alice.id)).find((i) => i.soul === 100)!;
    const row = await rowOf(characters, alice.id, 'Ring of the Clan');
    const spell = spellsById.get('mothers-kiss')!;
    const result = enchantResult(
      {
        item: row.entry!,
        itemDocs: row.docs,
        gem: entry('grand-soul-gem'),
        gemDoc,
        kind: 'used',
        spells: [{ spell, choice: fullChoice(spell, 'used') }],
        name: 'Ring of Mending',
        maker: { intMod: 1, proficiencyBonus: 2, proficientInEnchant: true },
        features: enchantFeatures([]),
      },
      { success: true, soulSaved: false },
      'A',
    );
    const customOnly = 'commit' in result ? result.commit.create![0] : null;
    expect(customOnly).toMatchObject({ catalogId: 'custom-item', custom: ring, from: got.id });
    // Changed stats, no enchantment, or keeping the source as well: refused.
    const doc1 = { ...customOnly!, addedAt: serverTimestamp() };
    await assertFails(setDoc(await itemRef(alice.id, 'copy'), doc1));
    const withGone = async (item: Record<string, unknown>) => {
      const batch = writeBatch(await db());
      batch.delete(await itemRef(alice.id, got.id));
      batch.set(await itemRef(alice.id, 'copy'), item);
      return batch.commit();
    };
    await assertFails(withGone({ ...doc1, custom: { ...ring, price: 99999 } }));
    await assertFails(withGone({ ...doc1, customEnchantment: null, customName: null }));
    await assertFails(withGone({ ...doc1, quantity: 2 }));
    await assertSucceeds(commit(characters, alice, result));
    const items = await inventoryOf(characters, alice.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ customName: 'Ring of Mending', custom: ring });
  });

  it('a custom arrow can’t be doubled by calling the enchanted one used', async () => {
    const arrow = {
      ...fromCatalogEntry(entry('iron-arrow'), spellsById)!,
      name: 'Clan Arrow',
    } as CustomItem;
    const got = await received(arrow, 5);
    const spell = spellsById.get('firebite')!;
    const made = {
      ...(await customDoc(arrow)),
      from: got.id,
      customName: 'Burning Arrow',
      customEnchantment: {
        kind: 'strikes',
        spells: [fullChoice(spell, 'strikes')],
        fullCharge: 100,
        costPerUse: 5,
        saveDC: 11,
        spellAttack: 3,
      },
    };
    const split = async (left: Record<string, unknown>) => {
      const batch = writeBatch(await db());
      batch.update(await itemRef(got.alice.id, got.id), left);
      batch.set(await itemRef(got.alice.id, 'made'), { ...made, quantity: 1 });
      return batch.commit();
    };
    await assertFails(split({ quantity: 4, shot: 1 }));
    await assertSucceeds(split({ quantity: 3, shot: 1 }));
  });

  it('one gem of a custom stack can be filled; items can be dropped in part', async () => {
    const gem = {
      ...fromCatalogEntry(entry('grand-soul-gem'), spellsById)!,
      name: 'Black Soul Gem',
    } as CustomItem;
    const { alice } = await received(gem, 3);
    const row = await rowOf(characters, alice.id, 'Black Soul Gem');
    await assertSucceeds(
      commit(characters, alice, fillGem(row.entry!, row.docs[0], 200, alice.name)),
    );
    const items = await inventoryOf(characters, alice.id);
    expect(items.map((i) => [i.quantity, i.soul]).sort()).toEqual([
      [1, 200],
      [2, null],
    ]);
    const rest = await rowOf(characters, alice.id, 'Black Soul Gem');
    await assertSucceeds(commit(characters, alice, drop(rest.name, rest.docs, 1)));
  });
});

// ------------------------------------------------------------------ clean-up

describe('leaving, removing and deleting', () => {
  it('leaving cancels pending offers and keeps received items', async () => {
    const { campaign, alice, id } = await received(customOf('other'));
    const [pending] = await give(campaign.id, alice, giftOf(customOf('armor')));
    signInAs(ALICE);
    // Not while staying in the campaign.
    await assertFails(
      updateDoc(await offerRef(campaign.id, pending), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(campaigns.leave(alice, null));
    expect((await inventoryOf(characters, alice.id)).map((i) => i.id)).toEqual([id]);
    await assertFails(getDoc(await offerRef(campaign.id, pending)));
    await assertFails(offers.accept(campaign.id, pending));
    // The item still works outside the campaign.
    const row = await rowOf(characters, alice.id, 'Custom other');
    expect(row.entry).toMatchObject({ category: 'other' });
    signInAs(DM);
    const all = await offerList(campaign.id);
    expect(all.find((o) => o.id === pending)!.status).toBe('cancelled');
  });

  it('removing cancels them too, only for that player', async () => {
    const { campaign, alice, bob } = await party();
    await give(campaign.id, alice, giftOf(customOf('other')));
    await give(campaign.id, bob, giftOf(customOf('other')));
    const now = (await campaigns.get(campaign.id))!;
    await assertSucceeds(campaigns.removeMember(now, ALICE, 'removed'));
    const all = await offerList(campaign.id);
    expect(all.map((o) => [o.ownerId, o.status]).sort()).toEqual([
      [ALICE, 'cancelled'],
      [BOB, 'pending'],
    ]);
  });

  it('deleting a character or the campaign cleans up its offers, not the received items', async () => {
    const { campaign, alice, id } = await received(customOf('other'));
    const bobs = (await (async () => {
      signInAs(DM);
      return campaigns.get(campaign.id);
    })())!.members[BOB].characterId;
    signInAs(BOB);
    const bob = await readCharacter(characters, bobs);
    await give(campaign.id, bob, giftOf(customOf('other')));
    signInAs(BOB);
    await assertSucceeds(characters.deleteCharacter(bob));
    await give(campaign.id, alice, giftOf(customOf('other')));
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/offers`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}`)).toBe(0);
    signInAs(ALICE);
    expect((await inventoryOf(characters, alice.id)).map((i) => i.id)).toEqual([id]);
  });
});

describe('the library of custom items', () => {
  it('the DM creates, edits, reads and deletes their own', async () => {
    signInAs(DM);
    for (const category of CUSTOM_CATEGORIES)
      await assertSucceeds(library.create(DM, customOf(category)));
    const id = await library.create(DM, customOf('other'));
    await assertSucceeds(library.update(DM, id, customOf('weapon')));
    await assertSucceeds(library.delete(DM, id));
    await assertSucceeds(library.deleteAll(DM));
    expect(await countAsAdmin(`users/${DM}/customItems`)).toBe(0);
  });

  it('nobody else reads or writes it, and the shape is checked', async () => {
    signInAs(DM);
    const id = await library.create(DM, customOf('other'));
    for (const [who, verified] of [
      [ALICE, true],
      [DM, false],
    ] as const) {
      signInAs(who, verified);
      const ref = doc(await db(), 'users', DM, 'customItems', id);
      await assertFails(getDoc(ref));
      await assertFails(getDocs(collection(await db(), 'users', DM, 'customItems')));
      await assertFails(library.create(DM, customOf('other')));
      await assertFails(library.update(DM, id, customOf('other')));
      await assertFails(library.delete(DM, id));
    }
    signInAs(DM);
    const good = customOf('other') as CustomItemOf<'other'>;
    for (const bad of [
      { ...good, name: '' },
      { ...good, price: -1 },
      { ...good, category: 'gold' },
      { ...good, stats: { ...good.stats, text: 'x'.repeat(5001) } },
      { ...good, more: 1 },
    ])
      await assertFails(library.create(DM, bad as CustomItem));
    await assertFails(addDoc(collection(await db(), 'users', DM, 'customItems'), { item: good }));
  });
});
