/**
 * The feature engine's writes, as the sheet sends them: a power or toggle (useFeature /
 * endFeature -> SheetStore.apply -> savePlayState), temporary Health, and Meditation's short
 * rest with an item's use back (one inventory batch with the whole play state).
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { Character, WithId } from '../src/app/models';
import {
  damagePool,
  takeLongRest,
  takeShortRest,
} from '../src/app/pages/character-sheet/logic/actions';
import {
  add,
  longRestCharges,
  magickaRecharge,
  meditationItemChange,
  useCharge,
} from '../src/app/pages/character-sheet/logic/armory-actions';
import { hoardScroll, PARCHMENT_ID } from '../src/app/pages/character-sheet/logic/enchanting';
import { inventoryWrite } from '../src/app/pages/character-sheet/logic/inventory-write';
import { levelWrite } from '../src/app/pages/character-sheet/logic/level-write';
import { fillDrafts } from './level-drafts';
import { deriveSheet, SheetState } from '../src/app/pages/character-sheet/logic/derive';
import {
  endFeature,
  shout,
  spendDamageOptions,
  spendExertion,
  useFeature,
} from '../src/app/pages/character-sheet/logic/feature-actions';
import { hitSpend } from '../src/app/pages/character-sheet/logic/alchemy-actions';
import { fullCatalog, sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { levelUpResult } from '../src/app/pages/character-sheet/logic/level-wizard';
import { CharacterBackend } from '../src/app/services/character-backend';
import { VOICE_KEY } from '../src/app/rules/shouts';
import { closeAll, resetDatabase, signInAs } from './emulator';
import { ALICE, classChoices, createActiveCharacter, MALLORY, readCharacter } from './fixtures';
import { commit, entry, inventoryOf } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

const viewOf = (c: WithId<Character>, state: SheetState = stateOf(c)) =>
  deriveSheet(c, state, [], sheetData, fullCatalog);

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Refused: ${result.problem}`);
  return result;
}

/** What the autosaver sends after `apply()`. */
async function save(c: WithId<Character>, state: SheetState): Promise<WithId<Character>> {
  await backend.savePlayState(c.id, state);
  return readCharacter(backend, c.id);
}

describe('powers and toggles', () => {
  it('turns a toggle on (uses and activeFeatures) and ends it', async () => {
    let c = await createActiveCharacter(backend, { raceId: 'redguard' });
    const on = ok(useFeature(stateOf(c), viewOf(c), 'race:Adrenaline Rush'));
    c = await save(c, on.state);
    expect(c.activeFeatures).toEqual({ 'race:Adrenaline Rush': '' });
    expect(c.powerUses).toEqual({ 'race:Adrenaline Rush': 1 });
    const off = ok(endFeature(stateOf(c), viewOf(c), 'race:Adrenaline Rush'));
    c = await save(c, off.state);
    expect(c.activeFeatures).toEqual({});
  });

  it('a long rest clears toggles, uses and temporary Health', async () => {
    let c = await createActiveCharacter(backend, { raceId: 'nord' });
    const on = ok(useFeature(stateOf(c), viewOf(c), 'race:Woad'));
    c = await save(c, { ...on.state, tempHealth: 6 });
    expect(c.tempHealth).toBe(6);
    const rest = ok(takeLongRest(stateOf(c), viewOf(c)));
    c = await save(c, rest.state);
    expect(c).toMatchObject({ activeFeatures: {}, tempHealth: 0, powerUses: {} });
  });

  it('damage takes temporary Health first', async () => {
    let c = await createActiveCharacter(backend);
    c = await save(c, { ...stateOf(c), tempHealth: 5 });
    const hit = ok(damagePool(stateOf(c), viewOf(c), 'health', 3));
    c = await save(c, hit.state);
    expect(c.tempHealth).toBe(2);
  });

  it('refuses more than 20 toggles, and temporary Health below 0 or above 1000', async () => {
    const c = await createActiveCharacter(backend);
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`feature:t${i}`, '']));
    await assertFails(backend.savePlayState(c.id, { ...stateOf(c), activeFeatures: many }));
    await assertFails(backend.savePlayState(c.id, { ...stateOf(c), tempHealth: -1 }));
    await assertFails(backend.savePlayState(c.id, { ...stateOf(c), tempHealth: 1001 }));
    await assertFails(backend.savePlayState(c.id, { ...stateOf(c), tempHealth: 2.5 }));
    await assertSucceeds(backend.savePlayState(c.id, { ...stateOf(c), tempHealth: 1000 }));
  });

  it('refuses another user', async () => {
    const c = await createActiveCharacter(backend, { raceId: 'nord' });
    const on = ok(useFeature(stateOf(c), viewOf(c), 'race:Woad'));
    signInAs(MALLORY);
    await assertFails(backend.savePlayState(c.id, on.state));
  });
});

/** A level up as the Level dialog writes it (levelUpResult -> levelWrite -> saveLevel). */
async function levelUp(
  c: WithId<Character>,
  to: number,
  picks: Parameters<typeof fillDrafts>[2] = {},
): Promise<WithId<Character>> {
  const input = { character: c, state: stateOf(c), items: [], data: sheetData };
  const change = ok(levelUpResult(input, fillDrafts(input, to, picks)));
  const { save, log } = levelWrite(c, stateOf(c), change, ALICE);
  await backend.saveLevel(c.id, save, log);
  return readCharacter(backend, c.id);
}

describe('Meditation', () => {
  it('a short rest with Meditation and an item +1 use, in one batch', async () => {
    let c = await levelUp(await createActiveCharacter(backend), 4);
    c = await save(c, {
      ...stateOf(c),
      resources: { health: 5, magicka: 10, fatigue: 1, hitDiceSpent: 0 },
    });
    c = await commit(backend, c, add(entry('firebite-club'), 1, c.name));
    const [club] = await inventoryOf(backend, c.id);
    c = await commit(backend, c, useCharge(entry('firebite-club'), club, c.name));
    const [spent] = await inventoryOf(backend, c.id);

    const view = deriveSheet(c, stateOf(c), [spent], sheetData, fullCatalog);
    const rest = ok(takeShortRest(stateOf(c), view, [], { meditate: true }));
    const change = ok(meditationItemChange(spent, entry('firebite-club')));
    c = await commit(backend, c, {
      commit: { update: [change], state: rest.state, log: rest.log },
    });
    expect(c.resources!.magicka).toBe(30);
    expect(c.powerUses['feature:meditation']).toBe(1);
    const [after] = await inventoryOf(backend, c.id);
    expect(after.charge).toBe(change.change.charge);
  });
});

describe('batch 2: damage options and exertions', () => {
  it('Charged Steel spends its use in the same batch as a Strikes enchantment', async () => {
    let c = await createActiveCharacter(backend, classChoices('warrior'));
    c = await levelUp(c, 11, { 3: { subclassId: 'knight' } });
    c = await commit(backend, c, add(entry('firebite-dagger'), 1, c.name));
    const [dagger] = await inventoryOf(backend, c.id);
    await backend.setEquipped(c.id, dagger.id, true);
    const items = await inventoryOf(backend, c.id);
    const view = deriveSheet(c, stateOf(c), items, sheetData, fullCatalog);
    const attack = view.attacks[0];
    const option = attack.damageOptions.find((o) => o.featureKey === 'feature:charged-steel')!;
    const picked = ok(spendDamageOptions(stateOf(c), view, attack, [option.key]));
    const spend = hitSpend({
      characterName: c.name,
      weaponName: attack.weapon.name,
      weaponId: dagger.id,
      strike: { entry: entry('firebite-dagger'), docs: items, strike: attack.strike! },
      poisons: c.weaponPoisons,
    });
    c = await commit(backend, c, { commit: { ...spend.commit!, state: picked.state } });
    expect(c.powerUses['feature:charged-steel']).toBe(1);
    const [after] = await inventoryOf(backend, c.id);
    expect(after.charge).not.toBeNull();
  });

  it('a power attack saves its fatigue', async () => {
    let c = await createActiveCharacter(backend, classChoices('warrior'));
    c = await commit(backend, c, add(entry('iron-longsword'), 1, c.name));
    const [sword] = await inventoryOf(backend, c.id);
    await backend.setEquipped(c.id, sword.id, true);
    const items = await inventoryOf(backend, c.id);
    const view = deriveSheet(c, stateOf(c), items, sheetData, fullCatalog);
    const paid = ok(spendExertion(stateOf(c), view, view.attacks[0].powerAttack, 'Power attack'));
    c = await save(c, paid.state);
    expect(c.resources!.fatigue).toBe(view.pools.fatigue.max - 2);
  });
});

describe('batch 3: Sneak Attack', () => {
  it('Absorbing Blade: rolling Sneak Attack restores magicka, saved with the play state', async () => {
    let c = await createActiveCharacter(backend, classChoices('assassin'));
    c = await levelUp(c, 17, { 3: { subclassId: 'nightblade' } });
    c = await save(c, {
      ...stateOf(c),
      resources: { health: 10, magicka: 2, fatigue: 5, hitDiceSpent: 0 },
    });
    c = await commit(backend, c, add(entry('iron-dagger'), 1, c.name));
    const [dagger] = await inventoryOf(backend, c.id);
    await backend.setEquipped(c.id, dagger.id, true);
    const items = await inventoryOf(backend, c.id);
    const view = deriveSheet(c, stateOf(c), items, sheetData, fullCatalog);
    const sneak = view.attacks[0].damageOptions.find((o) => o.label.startsWith('Sneak Attack'))!;
    const used = ok(spendDamageOptions(stateOf(c), view, view.attacks[0], [sneak.key]));
    c = await save(c, used.state);
    expect(c.resources!.magicka).toBe(8);
  });
});

describe('batch 4: shouts and techniques', () => {
  it('a Tongue shouts (the Voice in powerUses), then a short rest clears it', async () => {
    let c = await createActiveCharacter(backend, { raceId: 'nord', ...classChoices('barbarian') });
    c = await levelUp(c, 3, { 3: { subclassId: 'tongue' } });
    const view = viewOf(c);
    const [first] = view.shouts;
    const shouted = ok(shout(stateOf(c), view, first.shout.id, 1));
    c = await save(c, shouted.state);
    expect(c.powerUses).toEqual({ [VOICE_KEY]: 1 });
    const rest = ok(takeShortRest(stateOf(c), viewOf(c), []));
    c = await save(c, rest.state);
    expect(c.powerUses).toEqual({});
  });

  it("a Monk's Flurry of Blows spends 2 fatigue", async () => {
    let c = await createActiveCharacter(backend, classChoices('monk'));
    c = await levelUp(c, 2);
    const used = ok(
      useFeature(stateOf(c), viewOf(c), 'feature:disciplined-breath', {
        choice: 'Flurry of Blows',
      }),
    );
    c = await save(c, used.state);
    expect(c.resources!.fatigue).toBe(viewOf(c).pools.fatigue.max - 2);
  });
});

describe('batch 5: Enchanter and Master Enchanter', () => {
  const maker = { intMod: 3, proficiencyBonus: 6, proficientInEnchant: true };

  it('Scroll Hoard: the fading scroll and the use in one batch; a long rest removes it', async () => {
    let c = await createActiveCharacter(backend, classChoices('sorcerer'));
    c = await levelUp(c, 17, { 3: { subclassId: 'enchanter' } });
    const spell = sheetData.spells.spells.find((s) => s.id === c.knownSpells[0].spellId)!;
    const view = viewOf(c);
    const hoard = view.features.find((f) => f.id === 'scroll-hoard')!;
    const used = ok(useFeature(stateOf(c), view, hoard.key, { spellId: spell.id }));
    c = await commit(backend, c, {
      commit: { create: [hoardScroll(spell, maker)], state: used.state, log: used.log },
    });
    expect(c.powerUses[hoard.key]).toBe(1);
    const items = await inventoryOf(backend, c.id);
    expect(items.map((i) => [i.catalogId, i.fades])).toEqual([[PARCHMENT_ID, true]]);

    const rest = longRestCharges(items, (i) => fullCatalog.get(i.catalogId), true);
    c = await commit(backend, c, rest!);
    expect(await inventoryOf(backend, c.id)).toEqual([]);
  });

  it('refuses `fades` on anything but an added scroll', async () => {
    const c = await createActiveCharacter(backend, classChoices('sorcerer'));
    const spell = sheetData.spells.spells.find((s) => s.id === c.knownSpells[0].spellId)!;
    const scroll = hoardScroll(spell, maker);
    const { batch, log } = inventoryWrite(
      c,
      stateOf(c),
      {
        create: [{ ...scroll, customEnchantment: { ...scroll.customEnchantment!, kind: 'used' } }],
        log: { kind: 'item', text: 'x', detail: null, flag: null },
      },
      ALICE,
    );
    await assertFails(backend.commitInventory(c.id, batch, log));
  });

  it('Master Enchanter: magicka into charge with the play state, in one batch', async () => {
    let c = await createActiveCharacter(backend, classChoices('bard'));
    c = await commit(backend, c, add(entry('firebite-club'), 1, c.name));
    let [club] = await inventoryOf(backend, c.id);
    c = await commit(backend, c, useCharge(entry('firebite-club'), club, c.name));
    [club] = await inventoryOf(backend, c.id);
    const view = deriveSheet(c, stateOf(c), [club], sheetData, fullCatalog);
    const result = ok(
      magickaRecharge(entry('firebite-club'), club, 50, view.pools.magicka.current, c.name),
    );
    const now = view.pools.magicka.current;
    c = await commit(backend, c, {
      commit: {
        ...result.commit,
        state: {
          ...stateOf(c),
          resources: {
            health: view.pools.health.current,
            magicka: now - result.spent,
            fatigue: view.pools.fatigue.current,
            hitDiceSpent: 0,
          },
        },
      },
    });
    expect(c.resources!.magicka).toBe(now - result.spent);
    const [after] = await inventoryOf(backend, c.id);
    expect(after.charge).toBeNull();
  });
});
