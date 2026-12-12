/**
 * The Armory and the Inventory: buying and adding items, using, dropping, equipping,
 * charges, soul gems, recharging, scrolls and Strikes, each one batch as the sheet writes
 * it (an action from logic/armory-actions.ts or alchemy-actions.ts -> inventoryWrite ->
 * CharacterBackend.commitInventory).
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  add,
  buy,
  drop,
  fillGem,
  longRestCharges,
  readScroll,
  recharge,
  sell,
  useCharge,
  useItem,
} from '../src/app/pages/character-sheet/logic/armory-actions';
import { hitSpend } from '../src/app/pages/character-sheet/logic/alchemy-actions';
import { entryOf } from '../src/app/rules/equipment';
import { strikeOf } from '../src/app/rules/strikes';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY } from './fixtures';
import { catalogFor, commit, entry, giveGold, inventoryOf, rowOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

describe('the Armory', () => {
  it('Buy: the item, the gold and the journal in one batch', async () => {
    let character = await giveGold(backend, await createActiveCharacter(backend), 100);
    const sword = entry('iron-longsword');
    const gold = character.gold;
    character = await commit(backend, character, buy(sword, 1, gold, character.name));
    expect(character.gold).toBe(gold - sword.price!);
    const [item] = await inventoryOf(backend, character.id);
    expect(item).toMatchObject({ catalogId: 'iron-longsword', acquiredBy: 'bought' });
  });

  it('Add: a stack of potions, free', async () => {
    let character = await createActiveCharacter(backend);
    const potion = entry('standard-restore-health');
    character = await commit(backend, character, add(potion, 3, character.name));
    const [item] = await inventoryOf(backend, character.id);
    expect(item).toMatchObject({ quantity: 3, acquiredBy: 'added', pricePaid: null });
  });

  it('refuses items for an unverified email or for someone else', async () => {
    const character = await createActiveCharacter(backend);
    signInAs(ALICE, false);
    await assertFails(commit(backend, character, add(entry('iron-longsword'), 1, character.name)));
    signInAs(MALLORY);
    await assertFails(commit(backend, character, add(entry('iron-longsword'), 1, character.name)));
  });

  it('refuses an item that is created equipped, used or with more than 999', async () => {
    const character = await createActiveCharacter(backend);
    const db = await emulatorFirebase.firestore();
    const base = {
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
    };
    const ref = () => doc(db, 'characters', character.id, 'inventory', `i${Math.random()}`);
    await assertSucceeds(setDoc(ref(), base));
    await assertFails(setDoc(ref(), { ...base, equipped: true }));
    await assertFails(setDoc(ref(), { ...base, usesSpent: 1 }));
    await assertFails(setDoc(ref(), { ...base, quantity: 1000 }));
    await assertFails(setDoc(ref(), { ...base, customName: 'Mine' }));
  });
});

describe('the Inventory', () => {
  it('drinks one potion, drops some, drops the rest', async () => {
    let character = await createActiveCharacter(backend);
    const potion = entry('standard-restore-health');
    character = await commit(backend, character, add(potion, 4, character.name));
    let row = await rowOf(backend, character.id, potion.id);
    character = await commit(backend, character, useItem(potion, row.docs, character.name));
    row = await rowOf(backend, character.id, potion.id);
    expect(row.quantity).toBe(3);
    character = await commit(backend, character, drop(row.name, row.docs, 2));
    row = await rowOf(backend, character.id, potion.id);
    character = await commit(backend, character, drop(row.name, row.docs, 1));
    expect(await inventoryOf(backend, character.id)).toEqual([]);
  });

  it('drinks three at once and sells two: one batch each', async () => {
    let character = await createActiveCharacter(backend);
    const potion = entry('standard-restore-health');
    character = await commit(backend, character, add(potion, 6, character.name));
    let row = await rowOf(backend, character.id, potion.id);
    character = await commit(backend, character, useItem(potion, row.docs, character.name, 3));
    row = await rowOf(backend, character.id, potion.id);
    expect(row.quantity).toBe(3);
    const gold = character.gold;
    const sale = (count: number) =>
      sell({
        entry: potion,
        docs: row.docs,
        price: potion.price,
        count,
        gold: character.gold,
        characterName: character.name,
        bonus: null,
      });
    character = await commit(backend, character, sale(2));
    expect(character.gold).toBe(gold + 35);
    row = await rowOf(backend, character.id, potion.id);
    expect(row.quantity).toBe(1);
    character = await commit(backend, character, sale(1));
    expect(await inventoryOf(backend, character.id)).toEqual([]);
  });

  it('equips and unequips (setEquipped)', async () => {
    let character = await createActiveCharacter(backend);
    character = await commit(backend, character, add(entry('iron-dagger'), 1, character.name));
    const [dagger] = await inventoryOf(backend, character.id);
    await assertSucceeds(backend.setEquipped(character.id, dagger.id, true));
    await assertSucceeds(backend.setEquipped(character.id, dagger.id, false));
  });

  it('uses the charge of an enchanted item, and a long rest gives it back', async () => {
    let character = await createActiveCharacter(backend);
    const axe = entry('shockbite-war-axe');
    character = await commit(backend, character, add(axe, 1, character.name));
    let row = await rowOf(backend, character.id, axe.id);
    character = await commit(backend, character, useCharge(axe, row.docs[0], character.name));
    row = await rowOf(backend, character.id, axe.id);
    expect(row.docs[0].charge).toBe(4);
    const items = await inventoryOf(backend, character.id);
    const rest = longRestCharges(items, (i) => entryOf(i, catalogFor(items)), true);
    expect(rest).not.toBeNull();
    character = await commit(backend, character, rest!);
    row = await rowOf(backend, character.id, axe.id);
    expect(row.docs[0].charge).toBeNull();
  });

  it('fills one soul gem of a stack and recharges an item with it', async () => {
    let character = await createActiveCharacter(backend);
    const gem = entry('common-soul-gem');
    const axe = entry('shockbite-war-axe');
    character = await commit(backend, character, add(gem, 3, character.name));
    character = await commit(backend, character, add(axe, 1, character.name));
    let axeRow = await rowOf(backend, character.id, axe.id);
    for (let i = 0; i < 3; i++) {
      character = await commit(backend, character, useCharge(axe, axeRow.docs[0], character.name));
      axeRow = await rowOf(backend, character.id, axe.id);
    }
    const gems = await rowOf(backend, character.id, gem.id);
    character = await commit(backend, character, fillGem(gem, gems.docs[0], 80, character.name));
    const filled = (await inventoryOf(backend, character.id)).find((i) => i.soul === 80)!;
    character = await commit(
      backend,
      character,
      recharge(gem, filled, axe, axeRow.docs[0], true, character.name),
    );
    axeRow = await rowOf(backend, character.id, axe.id);
    expect(axeRow.docs[0].charge).toBeNull();
    expect((await inventoryOf(backend, character.id)).some((i) => i.soul !== null)).toBe(false);
  });

  it('reads a scroll (cast), and one crumbles (failed)', async () => {
    let character = await createActiveCharacter(backend);
    const scroll = entry('scroll-of-burden');
    character = await commit(backend, character, add(scroll, 2, character.name));
    for (const cast of [true, false]) {
      const row = await rowOf(backend, character.id, scroll.id);
      character = await commit(
        backend,
        character,
        readScroll(scroll, row.docs, cast, 'Burden', character.name, false),
      );
    }
    expect(await inventoryOf(backend, character.id)).toEqual([]);
  });

  it('a Strikes weapon spends a use on a hit', async () => {
    let character = await createActiveCharacter(backend);
    const dagger = entry('firebite-dagger');
    character = await commit(backend, character, add(dagger, 1, character.name));
    const row = await rowOf(backend, character.id, dagger.id);
    const spend = hitSpend({
      characterName: character.name,
      weaponName: dagger.name,
      weaponId: row.docs[0].id,
      strike: { entry: dagger, docs: row.docs, strike: strikeOf(dagger)! },
      poisons: character.weaponPoisons,
    });
    expect(spend.commit).not.toBeNull();
    character = await commit(backend, character, { commit: spend.commit! });
    expect((await rowOf(backend, character.id, dagger.id)).docs[0].charge).toBe(9);
  });

  it('Overcharge Item: a Used enchantment spends two uses in one write', async () => {
    let character = await createActiveCharacter(backend);
    const ring = entry('ring-of-fireball');
    character = await commit(backend, character, add(ring, 1, character.name));
    const row = await rowOf(backend, character.id, ring.id);
    character = await commit(
      backend,
      character,
      useCharge(ring, row.docs[0], character.name, 'dc'),
    );
    expect((await rowOf(backend, character.id, ring.id)).docs[0].charge).toBe(27);
  });

  it('Overcharge Item: an overcharged strike spends two uses, or two arrows from two stacks', async () => {
    let character = await createActiveCharacter(backend);
    const dagger = entry('firebite-dagger');
    const arrows = entry('arrow-of-wasting-flame');
    character = await commit(backend, character, add(dagger, 1, character.name));
    character = await commit(backend, character, add(arrows, 1, character.name));
    character = await commit(backend, character, add(arrows, 1, character.name));
    for (const source of [dagger, arrows]) {
      const row = await rowOf(backend, character.id, source.id);
      const spend = hitSpend({
        characterName: character.name,
        weaponName: source.name,
        weaponId: source === dagger ? row.docs[0].id : 'bow',
        strike: { entry: source, docs: row.docs, strike: strikeOf(source)! },
        poisons: character.weaponPoisons,
        overcharge: 'dice',
      });
      expect(spend.overcharged).toBe('dice');
      character = await commit(backend, character, { commit: spend.commit! });
    }
    expect((await rowOf(backend, character.id, dagger.id)).docs[0].charge).toBe(8);
    const left = await inventoryOf(backend, character.id);
    expect(left.map((i) => i.catalogId)).toEqual(['firebite-dagger']);
  });
});
