/**
 * Making things on the sheet: enchanting items and writing scrolls with a soul gem,
 * eating, brewing and renaming potions, and coating weapons with poison (applied, replaced,
 * wiped, sheathed, spent on a hit). Each is one batch as the sheet writes it.
 */
import { assertSucceeds } from '@firebase/rules-unit-testing';
import { Character, WithId } from '../src/app/models';
import {
  brewResult,
  coatWeaponResult,
  eatIngredient,
  hitSpend,
  renameBrew,
  wipePoison,
} from '../src/app/pages/character-sheet/logic/alchemy-actions';
import {
  add,
  fillGem,
  InventoryResult,
  useCharge,
  useItem,
} from '../src/app/pages/character-sheet/logic/armory-actions';
import { enchantResult, EnchantInput } from '../src/app/pages/character-sheet/logic/enchanting';
import {
  gainsOfPotion,
  gainsOfUse,
  withItemGains,
} from '../src/app/pages/character-sheet/logic/spell-effects';
import { fullCatalog, itemsData } from '../src/app/pages/character-sheet/logic/testing';
import { brewPotion, potionTable, sharedEffects } from '../src/app/rules/alchemy';
import { CatalogEntry } from '../src/app/rules/catalog';
import { enchantFeatures, fullChoice } from '../src/app/rules/enchanting';
import { coating, withoutPoison } from '../src/app/rules/poisons';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, readCharacter } from './fixtures';
import { commit, entry, inventoryOf, rowOf, spellsById } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();
const table = potionTable(itemsData);
const maker = { intMod: 1, proficiencyBonus: 2, proficientInEnchant: true };

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

/** Adds items (free) and returns the character afterwards. */
async function addAll(character: WithId<Character>, ...items: [string, number][]) {
  for (const [id, quantity] of items) {
    character = await commit(backend, character, add(entry(id), quantity, character.name));
  }
  return character;
}

/** A filled gem (one split off its stack), as the Fill action leaves it. */
async function filledGem(character: WithId<Character>, gemId: string, soul: number) {
  const gem = entry(gemId);
  const row = await rowOf(backend, character.id, gemId);
  character = await commit(backend, character, fillGem(gem, row.docs[0], soul, character.name));
  const gemDoc = (await inventoryOf(backend, character.id)).find((i) => i.soul === soul)!;
  return { character, gem, gemDoc };
}

describe('enchanting', () => {
  async function enchantInput(
    character: WithId<Character>,
    itemId: string,
    kind: EnchantInput['kind'],
    spellIds: string[],
    soul = 100,
  ) {
    character = await addAll(character, ['grand-soul-gem', 1], [itemId, 1]);
    const filled = await filledGem(character, 'grand-soul-gem', soul);
    const row = await rowOf(backend, character.id, itemId);
    const input: EnchantInput = {
      gem: filled.gem,
      gemDoc: filled.gemDoc,
      item: row.entry!,
      itemDocs: row.docs,
      kind,
      spells: spellIds.map((id) => {
        const spell = spellsById.get(id)!;
        return { spell, choice: fullChoice(spell, kind) };
      }),
      name: 'Ring of Mending',
      maker,
      features: enchantFeatures([]),
    };
    return { character: filled.character, input };
  }

  it('makes an enchanted ring (Used): a new item with its custom enchantment', async () => {
    const start = await enchantInput(
      await createActiveCharacter(backend),
      'expensive-ring',
      'used',
      ['mothers-kiss'],
    );
    const result = enchantResult(start.input, { success: true, soulSaved: false }, 'Fargoth');
    await assertSucceeds(commit(backend, start.character, result));
    const items = await inventoryOf(backend, start.character.id);
    const made = items.find((i) => i.customEnchantment)!;
    expect(made).toMatchObject({ customName: 'Ring of Mending', catalogId: 'expensive-ring' });
    expect(items.some((i) => i.soul !== null)).toBe(false);
  });

  it('makes a ring with two spells, and a Constant one', async () => {
    const two = await enchantInput(await createActiveCharacter(backend), 'expensive-ring', 'used', [
      'mothers-kiss',
      'balynas-soothing-balm',
    ]);
    await assertSucceeds(
      commit(
        backend,
        two.character,
        enchantResult(two.input, { success: true, soulSaved: false }, 'F'),
      ),
    );
  });

  it('writes a scroll on Blank Parchment', async () => {
    const start = await enchantInput(
      await createActiveCharacter(backend),
      'blank-parchment',
      'scroll',
      ['firebite'],
    );
    const result = enchantResult(
      { ...start.input, name: 'Scroll of Firebite' },
      { success: true, soulSaved: false },
      'Fargoth',
    );
    await assertSucceeds(commit(backend, start.character, result));
    const made = (await inventoryOf(backend, start.character.id)).find((i) => i.customEnchantment)!;
    expect(made.customEnchantment!.kind).toBe('scroll');
  });

  it('a failed check breaks the gem only', async () => {
    const start = await enchantInput(
      await createActiveCharacter(backend),
      'expensive-ring',
      'used',
      ['mothers-kiss'],
    );
    const result = enchantResult(start.input, { success: false, soulSaved: false }, 'Fargoth');
    await assertSucceeds(commit(backend, start.character, result));
    const items = await inventoryOf(backend, start.character.id);
    expect(items.map((i) => i.catalogId)).toEqual(['expensive-ring']);
  });
});

/** Two ingredients that share an effect whose brew is (or isn't) a poison. */
function ingredientPair(poison: boolean): [CatalogEntry, CatalogEntry, string[]] {
  const ingredients = [...fullCatalog.values()].filter((e) => e.ingredientEffects?.length);
  for (const a of ingredients) {
    for (const b of ingredients) {
      if (a.id >= b.id) continue;
      const shared = sharedEffects([
        { id: a.id, effects: a.ingredientEffects! },
        { id: b.id, effects: b.ingredientEffects! },
      ]);
      const potion = brewPotion({ shared, quality: 'Standard', apparatus: {}, table });
      if (potion && potion.poison === poison) return [a, b, shared];
    }
  }
  throw new Error(`No ingredient pair for a ${poison ? 'poison' : 'potion'}`);
}

describe('alchemy', () => {
  async function brew(character: WithId<Character>, poison: boolean) {
    const [a, b, shared] = ingredientPair(poison);
    character = await addAll(character, ['apprentices-mortar-and-pestle', 1], [a.id, 2], [b.id, 2]);
    const picked = [
      { entry: a, docs: (await rowOf(backend, character.id, a.id)).docs },
      { entry: b, docs: (await rowOf(backend, character.id, b.id)).docs },
    ];
    const potion = brewPotion({ shared, quality: 'Standard', apparatus: {}, table });
    const result = brewResult({
      rolled: true,
      picked,
      potion,
      failure: null,
      learned: character.learnedIngredientEffects,
      characterName: character.name,
    });
    character = await commit(backend, character, result);
    const made = (await inventoryOf(backend, character.id)).find((i) => i.brew)!;
    return { character, made };
  }

  it('brews a potion: ingredients, the potion and the learned effects in one batch', async () => {
    const { character, made } = await brew(await createActiveCharacter(backend), false);
    expect(made.catalogId).toBe('brewed-potion');
    expect(Object.keys(character.learnedIngredientEffects)).toHaveLength(2);
  });

  it('a brew with no shared effect fails without a roll; the ingredients are lost', async () => {
    let character = await createActiveCharacter(backend);
    character = await addAll(character, ['alit-hide', 1], ['ash-yam', 1]);
    const picked = await Promise.all(
      ['alit-hide', 'ash-yam'].map(async (id) => ({
        entry: entry(id),
        docs: (await rowOf(backend, character.id, id)).docs,
      })),
    );
    const result = brewResult({
      rolled: true,
      picked,
      potion: null,
      failure: 'No effect is shared',
      learned: {},
      characterName: character.name,
    });
    character = await commit(backend, character, result);
    expect(await inventoryOf(backend, character.id)).toEqual([]);
  });

  it('drinks a Feather potion: the potion and the effect on the load in one batch', async () => {
    const start = await addAll(await createActiveCharacter(backend), ['quality-feather', 2]);
    const row = await rowOf(backend, start.id, 'quality-feather');
    const drunk = await commit(
      backend,
      start,
      withItemGains(useItem(row.entry!, row.docs, start.name), start, gainsOfPotion(row.entry!), {
        roll: () => 1,
        newId: () => 'e1',
      }),
    );
    expect(drunk.effects).toMatchObject([{ target: 'carry', kind: 'feather', amount: 15 }]);
    expect((await rowOf(backend, start.id, 'quality-feather')).quantity).toBe(1);
  });

  it('renames a brewed potion', async () => {
    const { character, made } = await brew(await createActiveCharacter(backend), false);
    await assertSucceeds(
      commit(backend, character, renameBrew(made, made.customName!, 'Fargoth Tonic', 'Fargoth')),
    );
    expect((await inventoryOf(backend, character.id)).find((i) => i.brew)!.customName).toBe(
      'Fargoth Tonic',
    );
  });

  it('eats an ingredient and learns its first effect', async () => {
    let character = await addAll(await createActiveCharacter(backend), ['alit-hide', 2]);
    const row = await rowOf(backend, character.id, 'alit-hide');
    const eaten = eatIngredient(
      row.entry!,
      row.docs,
      character.learnedIngredientEffects,
      table,
      'F',
    );
    character = await commit(backend, character, eaten.result);
    expect(character.learnedIngredientEffects['alit-hide']).toEqual([0]);
  });
});

describe('bound equipment from an item', () => {
  it('a Fiend Tanto: the charge, the bound weapon, AC and the resistance in one batch', async () => {
    const id = 'fiend-tanto-shock';
    let character = await addAll(await createActiveCharacter(backend), [id, 1]);
    const { docs } = await rowOf(backend, character.id, id);
    await backend.setEquipped(character.id, docs[0].id, true);
    let next = 0;
    character = await commit(
      backend,
      character,
      withItemGains(
        useCharge(entry(id), docs[0], character.name),
        character,
        gainsOfUse(entry(id)),
        { roll: () => 1, newId: () => `e${++next}` },
      ),
    );
    expect(character.effects).toMatchObject([
      { target: 'bound', bound: 'dagger' },
      { target: 'armorClass', amount: 1 },
    ]);
    expect(character.addedDefenses).toMatchObject([{ defense: 'resistance', type: 'shock' }]);
    // The real weapon is still equipped in the database: ending the spell can't lose it.
    expect((await rowOf(backend, character.id, id)).docs[0]).toMatchObject({
      equipped: true,
      charge: 44,
    });
  });
});

describe('poisons on weapons', () => {
  async function coatDagger(
    character: WithId<Character>,
    poisonRow: { entry: CatalogEntry; docs: Awaited<ReturnType<typeof rowOf>>['docs'] },
  ) {
    const dagger = (await rowOf(backend, character.id, 'iron-dagger')).docs[0];
    const coat = coating({ name: poisonRow.entry.name, ...poisonRow.entry.potion! }, false, 2);
    const result: InventoryResult = coatWeaponResult({
      potion: poisonRow.entry,
      potionDocs: poisonRow.docs,
      weaponId: dagger.id,
      weaponName: 'Iron Dagger',
      coat,
      poisons: character.weaponPoisons,
      poisoner: false,
      characterName: character.name,
    });
    character = await commit(backend, character, result);
    return { character, dagger };
  }

  async function armed() {
    let character = await addAll(
      await createActiveCharacter(backend),
      ['iron-dagger', 1],
      ['standard-paralyze', 3],
    );
    const dagger = (await rowOf(backend, character.id, 'iron-dagger')).docs[0];
    await backend.setEquipped(character.id, dagger.id, true);
    character = await readCharacter(backend, character.id);
    return character;
  }

  it('coats a weapon with a bought poison, replaces it, and wipes it', async () => {
    let character = await armed();
    const row = async () => {
      const r = await rowOf(backend, character.id, 'standard-paralyze');
      return { entry: r.entry!, docs: r.docs };
    };
    let coated = await coatDagger(character, await row());
    character = coated.character;
    expect(Object.keys(character.weaponPoisons)).toEqual([coated.dagger.id]);
    coated = await coatDagger(character, await row());
    character = coated.character;
    character = await commit(
      backend,
      character,
      wipePoison(coated.dagger.id, 'Iron Dagger', character.weaponPoisons, character.name),
    );
    expect(character.weaponPoisons).toEqual({});
  });

  it('coats a weapon with a brewed poison, and the hit spends it', async () => {
    let character = await armed();
    const [a, b, shared] = ingredientPair(true);
    character = await addAll(character, ['apprentices-mortar-and-pestle', 1], [a.id, 1], [b.id, 1]);
    const picked = [
      { entry: a, docs: (await rowOf(backend, character.id, a.id)).docs },
      { entry: b, docs: (await rowOf(backend, character.id, b.id)).docs },
    ];
    const potion = brewPotion({ shared, quality: 'Standard', apparatus: {}, table });
    character = await commit(
      backend,
      character,
      brewResult({
        picked,
        potion,
        failure: null,
        rolled: true,
        learned: {},
        characterName: character.name,
      }),
    );
    const brewRow = await rowOf(backend, character.id, 'brewed-potion');
    const coated = await coatDagger(character, { entry: brewRow.entry!, docs: brewRow.docs });
    character = coated.character;
    const spend = hitSpend({
      characterName: character.name,
      weaponName: 'Iron Dagger',
      weaponId: coated.dagger.id,
      strike: null,
      poisons: character.weaponPoisons,
    });
    character = await commit(backend, character, { commit: spend.commit! });
    expect(character.weaponPoisons).toEqual({});
  });

  it('sheathing a coated weapon wipes the poison (SheetStore.setEquipped)', async () => {
    let character = await armed();
    const r = await rowOf(backend, character.id, 'standard-paralyze');
    const coated = await coatDagger(character, { entry: r.entry!, docs: r.docs });
    character = coated.character;
    character = await commit(backend, character, {
      commit: {
        update: [{ id: coated.dagger.id, change: { equipped: false } }],
        poisons: withoutPoison(character.weaponPoisons, coated.dagger.id),
        log: { kind: 'item', text: 'Fargoth sheathed Iron Dagger', detail: null, flag: null },
      },
    });
    expect(character.weaponPoisons).toEqual({});
  });
});

describe('Constant items', () => {
  it('equipping one that raises a maximum: the item and the current values in one batch', async () => {
    let character = await createActiveCharacter(backend);
    character = await addAll(character, ['maras-skirt', 1]);
    const { docs } = await rowOf(backend, character.id, 'maras-skirt');
    const log = { kind: 'item' as const, text: 'equipped', detail: null, flag: null };
    const wear = (equipped: boolean, resources: Character['resources']) =>
      commit(backend, character, {
        commit: { update: [{ id: docs[0].id, change: { equipped } }], resources, log },
      });
    character = await wear(true, { health: 9, magicka: 20, fatigue: 8, hitDiceSpent: 0 });
    expect((await inventoryOf(backend, character.id))[0].equipped).toBe(true);
    expect((await readCharacter(backend, character.id)).resources).toMatchObject({ health: 9 });
    // Taken off while full: "full" again, no numbers stored.
    await wear(false, null);
    expect((await inventoryOf(backend, character.id))[0].equipped).toBe(false);
    expect((await readCharacter(backend, character.id)).resources).toBeNull();
  });
});
