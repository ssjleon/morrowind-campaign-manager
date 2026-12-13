/**
 * Durability: damaging, breaking and repairing gear, each one batch as the sheet writes it
 * (logic/durability-actions.ts -> inventoryWrite -> CharacterBackend.commitInventory).
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { InventoryItem, WithId } from '../src/app/models';
import { add } from '../src/app/pages/character-sheet/logic/armory-actions';
import {
  damageItem,
  paySmith,
  repairItem,
} from '../src/app/pages/character-sheet/logic/durability-actions';
import { RepairView } from '../src/app/pages/character-sheet/logic/derive';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY } from './fixtures';
import { commit, entry, giveGold, rowOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();
const CUIRASS = 'steel:cuirass';
const HAMMER = 'journeymans-armorers-hammer';
const repair: RepairView = {
  neverFails: null,
  freeOnShortRest: null,
  bonusAction: null,
  armorFloor: null,
};

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

async function owning(...ids: string[]) {
  let character = await createActiveCharacter(backend);
  for (const id of ids) {
    character = await commit(backend, character, add(entry(id), 1, character.name));
  }
  return character;
}

const docOf = async (characterId: string, id: string): Promise<WithId<InventoryItem>> =>
  (await rowOf(backend, characterId, id)).docs[0];

const damage = (item: WithId<InventoryItem>, amount: number) =>
  damageItem({
    entry: entry(item.catalogId),
    item,
    amount,
    source: 'Armor Eater',
    repair,
    poisons: {},
    characterName: 'Fargoth',
  });

async function itemRef(characterId: string, itemId: string) {
  return doc(await emulatorFirebase.firestore(), 'characters', characterId, 'inventory', itemId);
}

describe('durability', () => {
  it('damages an equipped item, then breaks and unequips it in one batch', async () => {
    let character = await owning(CUIRASS);
    let item = await docOf(character.id, CUIRASS);
    await backend.setEquipped(character.id, item.id, true);
    item = await docOf(character.id, CUIRASS);
    character = await commit(backend, character, damage(item, 100));
    item = await docOf(character.id, CUIRASS);
    expect(item).toMatchObject({ durability: 350, equipped: true });
    await commit(backend, character, damage(item, 400));
    item = await docOf(character.id, CUIRASS);
    expect(item).toMatchObject({ durability: 0, equipped: false });
    await assertFails(backend.setEquipped(character.id, item.id, true));
  });

  it('repairs with a tool use; full durability removes the field; the last use the tool', async () => {
    let character = await owning(CUIRASS, HAMMER);
    character = await commit(backend, character, damage(await docOf(character.id, CUIRASS), 400));
    const fix = async (check: number) => {
      const toolDoc = await docOf(character.id, HAMMER);
      return repairItem({
        entry: entry(CUIRASS),
        item: await docOf(character.id, CUIRASS),
        tool: entry(HAMMER),
        toolDoc,
        check,
        shortRest: false,
        repair,
        characterName: character.name,
      });
    };
    character = await commit(backend, character, await fix(17));
    expect((await docOf(character.id, CUIRASS)).durability).toBe(220);
    character = await commit(backend, character, await fix(9));
    const tool = await docOf(character.id, HAMMER);
    expect(tool.usesSpent).toBe(2);
    await updateDoc(await itemRef(character.id, tool.id), { usesSpent: 19 });
    character = await commit(backend, character, await fix(25));
    const item = await docOf(character.id, CUIRASS);
    const stored = await getDoc(await itemRef(character.id, item.id));
    expect('durability' in stored.data()!).toBe(false);
    await expect(docOf(character.id, HAMMER)).rejects.toThrow('No inventory row');
  });

  it('pays a smith: the item and the gold', async () => {
    let character = await giveGold(backend, await owning(CUIRASS), 1000);
    character = await commit(backend, character, damage(await docOf(character.id, CUIRASS), 450));
    const gold = character.gold;
    const price = entry(CUIRASS).price!;
    character = await commit(
      backend,
      character,
      paySmith({
        entry: entry(CUIRASS),
        item: await docOf(character.id, CUIRASS),
        price,
        gold,
        characterName: character.name,
      }),
    );
    expect(character.gold).toBe(gold - Math.ceil(price / 4));
    expect('durability' in (await docOf(character.id, CUIRASS))).toBe(false);
  });

  it('a new item is damaged only when it was enchanted', async () => {
    const character = await owning(CUIRASS);
    const fields = {
      catalogId: CUIRASS,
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
    const made = {
      ...fields,
      customName: 'Warded Cuirass',
      customEnchantment: {
        kind: 'used',
        spells: [{ spellId: 'mothers-kiss', magnitude: null, duration: null }],
        fullCharge: 100,
        costPerUse: 10,
        saveDC: 12,
        spellAttack: 4,
      },
    };
    const create = async (id: string, data: object) =>
      setDoc(await itemRef(character.id, id), data);
    await assertSucceeds(create('a', { ...made, durability: 120 }));
    await assertSucceeds(create('b', { ...made, durability: 0 }));
    await assertSucceeds(create('c', made));
    await assertFails(create('d', { ...fields, durability: 120 }));
    await assertFails(create('e', { ...made, durability: -1 }));
  });

  it('refuses values out of range, other users and an unverified email', async () => {
    const character = await owning(CUIRASS);
    const item = await docOf(character.id, CUIRASS);
    const set = async (durability: unknown) =>
      updateDoc(await itemRef(character.id, item.id), { durability });
    await assertSucceeds(set(100));
    await assertFails(set(-1));
    await assertFails(set(10001));
    await assertFails(set(1.5));
    await assertFails(set(null));
    signInAs(MALLORY);
    await assertFails(set(50));
    signInAs(ALICE, false);
    await assertFails(set(50));
  });
});
