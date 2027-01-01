/**
 * Summons and companions in the initiative order: written through the app's InitiativeBackend
 * with the app's own plan (creature-order.ts). A player only ever touches their own creatures;
 * the DM moves or removes them; everyone else reads the name and the bar.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import creaturesJson from '../public/data/creatures.json';
import classesJson from '../public/data/classes.json';
import racesJson from '../public/data/races.json';
import skillsJson from '../public/data/skills.json';
import { BESTIARY_COLORS } from '../src/app/campaigns/bestiary';
import { bestiaryBook, NpcRaceData } from '../src/app/campaigns/npc-race';
import { CreatureView, creatureViews } from '../src/app/campaigns/creatures';
import { dmCharacterEntry, moveChanges, ownEntry } from '../src/app/campaigns/encounter-actions';
import {
  creaturesInOrder,
  playerAddPlan,
  sortedEntries,
} from '../src/app/campaigns/initiative-order';
import { Character, CreaturesData, InitiativeEntry, WithId } from '../src/app/models';
import { takeControl } from '../src/app/pages/character-sheet/logic/control-results';
import { creatureEntries } from '../src/app/pages/character-sheet/logic/creature-order';
import { creaturePoolResult } from '../src/app/pages/character-sheet/logic/creature-pool-results';
import { SheetState } from '../src/app/pages/character-sheet/logic/derive';
import { endCreature } from '../src/app/pages/character-sheet/logic/creature-results';
import { stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { creatureName } from '../src/app/rules/creatures';
import { CharacterBackend } from '../src/app/services/character-backend';
import { InitiativeBackend } from '../src/app/services/initiative-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY, readCharacter } from './fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const initiative = new InitiativeBackend();
const db = () => emulatorFirebase.firestore();
const bestiary = bestiaryBook(
  creaturesJson as unknown as CreaturesData,
  {
    races: racesJson,
    classes: classesJson,
    skills: skillsJson,
  } as unknown as NpcRaceData,
);
/** The longest name a creature of the player's can have: an NPC with a race. */
const LONGEST = bestiary.entries
  .flatMap((e) => [
    e,
    ...(e.kind === 'npc'
      ? bestiary.races.map((r) => bestiary.entry(`${e.key}:${r.id}:male`)!)
      : []),
  ])
  .map((e) => e.name)
  .sort((a, b) => b.length - a.length)[0];

beforeEach(resetDatabase);
afterAll(closeAll);

const entryRef = async (campaignId: string, id: string) =>
  doc(await db(), 'campaigns', campaignId, 'initiative', id);

async function entriesOf(campaignId: string): Promise<WithId<InitiativeEntry>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'initiative'));
  return sortedEntries(snapshot.docs.map((d) => ({ ...(d.data() as InitiativeEntry), id: d.id })));
}

const view = (character: { name: string }, id: string, name = 'Scamp', color = 'daedra') =>
  ({
    effect: { id, name, color },
    name: creatureName(name, character.name),
    stats: { bar: 100, pools: { collapsed: false } },
  }) as unknown as CreatureView;

/** Alice and Bob in the DM's running encounter, both in the order. */
async function party(aliceName = 'Nerevar') {
  const campaign = await createCampaign();
  signInAs(ALICE);
  const alice = await createActiveCharacter(characters, { name: aliceName }, ALICE);
  signInAs(BOB);
  const bob = await createActiveCharacter(characters, {}, BOB);
  await join(alice, campaign.id);
  await join(bob, campaign.id);
  signInAs(DM);
  await initiative.startEncounter(campaign.id);
  await addSelf(campaign.id, alice, 12);
  await addSelf(campaign.id, bob, 5);
  signInAs(ALICE);
  return { campaign, alice, bob };
}

async function addSelf(campaignId: string, character: WithId<Character>, value: number) {
  signInAs(character.ownerId);
  const plan = playerAddPlan(await entriesOf(campaignId), character.id, value);
  if (plan.kind === 'dmSet') throw new Error('Set by the DM');
  const moved = plan.kind === 'replace' ? (plan.creatures ?? []) : [];
  await initiative.setCharacterEntry(
    campaignId,
    ownEntry(character, value, plan.order),
    moved.map(({ id, order }) => ({ id, entry: { value, order } })),
  );
}

async function addCreature(campaignId: string, owner: WithId<Character>, creature: CreatureView) {
  const add = creatureEntries(await entriesOf(campaignId), owner, [creature]);
  await initiative.writeCreatures(campaignId, { add, bars: [], remove: [] });
  return add[0].id;
}

const ids = async (campaignId: string) => (await entriesOf(campaignId)).map((e) => e.id);

describe("a player's creatures in the order", () => {
  it('appear right after their owner; everyone in the campaign reads name and bar', async () => {
    const { campaign, alice, bob } = await party();
    const id = await addCreature(campaign.id, alice, view(alice, 'x'));
    signInAs(BOB);
    expect(await ids(campaign.id)).toEqual([alice.id, id, bob.id]);
    expect((await entriesOf(campaign.id))[1]).toMatchObject({
      name: 'Scamp (Nerevar)',
      bar: 100,
      value: 12,
    });
    signInAs(MALLORY);
    await assertFails(entriesOf(campaign.id));
  });

  it('the longest creature with a 60 character name is written in full', async () => {
    const name = 'N'.repeat(60);
    const { campaign, alice } = await party(name);
    expect(LONGEST.length).toBe(43);
    await addCreature(campaign.id, alice, view(alice, 'x', LONGEST, 'warrior'));
    const long = 'C'.repeat(56);
    const id = await addCreature(campaign.id, alice, view(alice, 'y', long, 'archer'));
    await assertSucceeds(
      initiative.writeCreatures(campaign.id, { add: [], bars: [{ id, bar: 1 }], remove: [] }),
    );
    const names = (await entriesOf(campaign.id)).map((e) => e.name);
    expect(names).toContain(`${LONGEST} (${name})`);
    expect(names).toContain(`${long} (${name})`);
    await assertFails(addCreature(campaign.id, alice, view(alice, 'z', 'C'.repeat(57), 'beasts')));
  });

  it('takes every Bestiary colour, and none', async () => {
    const { campaign, alice } = await party();
    for (const [i, color] of [...BESTIARY_COLORS, null].entries()) {
      await assertSucceeds(
        addCreature(campaign.id, alice, view(alice, `c${i}`, 'Orc Guard', color as string)),
      );
    }
    expect(await ids(campaign.id)).toHaveLength(2 + BESTIARY_COLORS.length + 1);
  });

  it('a creature taken over is saved with the use that took it, and changed later', async () => {
    const { alice } = await party();
    const wolf = bestiary.entry('creature:wolf')!;
    const request = {
      control: 'beast-tongue' as const,
      source: 'Beast Tongue',
      dc: null,
      duration: '10 minutes',
      maxLevel: null,
    };
    const saved = await readCharacter(characters, alice.id);
    const state = { ...stateOf(saved), powerUses: { 'race:Beast Tongue': 1 } };
    const taken = takeControl(state, { request, entry: wolf, health: 20, replaces: [] }, 1, 'w');
    if ('problem' in taken) throw new Error(taken.problem);
    await assertSucceeds(characters.savePlayState(alice.id, taken.state));
    const after = await readCharacter(characters, alice.id);
    expect(after.powerUses).toEqual({ 'race:Beast Tongue': 1 });
    expect(after.effects).toMatchObject([{ kind: 'controlled', name: 'Wolf', lost: 7, max: 27 }]);
    const ended = endCreature(stateOf(after), 'w');
    if ('problem' in ended) throw new Error(ended.problem);
    await assertSucceeds(characters.savePlayState(alice.id, ended.state));
    expect((await readCharacter(characters, alice.id)).effects).toEqual([]);
  });

  it('the bar changes, it moves with a new roll, and it goes when dismissed', async () => {
    const { campaign, alice, bob } = await party();
    const id = await addCreature(campaign.id, alice, view(alice, 'x'));
    await assertSucceeds(
      initiative.writeCreatures(campaign.id, { add: [], bars: [{ id, bar: 35 }], remove: [] }),
    );
    await assertSucceeds(addSelf(campaign.id, alice, 2));
    expect(await ids(campaign.id)).toEqual([bob.id, alice.id, id]);
    expect((await entriesOf(campaign.id))[2]).toMatchObject({ value: 2, bar: 35 });
    await assertSucceeds(
      initiative.writeCreatures(campaign.id, { add: [], bars: [], remove: [id] }),
    );
    expect(await ids(campaign.id)).toEqual([bob.id, alice.id]);
  });

  it('the Collapsed mark goes on and off; it can also join with it', async () => {
    const { campaign, alice } = await party();
    const id = await addCreature(campaign.id, alice, view(alice, 'x'));
    const mark = (collapsed: boolean) =>
      initiative.writeCreatures(campaign.id, {
        add: [],
        bars: [{ id, bar: 100, collapsed }],
        remove: [],
      });
    await assertSucceeds(mark(true));
    signInAs(BOB);
    expect((await entriesOf(campaign.id))[1]).toMatchObject({ bar: 100, collapsed: true });
    await assertFails(mark(false));
    signInAs(DM);
    await assertFails(mark(false));
    signInAs(ALICE);
    await assertSucceeds(mark(false));
    const down = view(alice, 'y');
    down.stats!.pools.collapsed = true;
    await assertSucceeds(addCreature(campaign.id, alice, down));
    const ref = await entryRef(campaign.id, id);
    const now = { updatedAt: serverTimestamp() };
    await assertFails(updateDoc(ref, { collapsed: 'yes', ...now }));
    await assertFails(updateDoc(ref, { fatigueSpent: 3, ...now }));
    await assertFails(updateDoc(ref, { bar: deleteField(), collapsed: true, ...now }));
  });

  it('a creature’s spent magicka and fatigue are saved with the sheet', async () => {
    const { alice } = await party();
    const saved = await readCharacter(characters, alice.id);
    const effect = {
      id: 's',
      target: 'creature' as const,
      kind: 'summon' as const,
      sourceKey: 'creature:scamp',
      name: 'Scamp',
      color: 'daedra',
      source: 'Summon Scamp',
      lost: 0,
      temp: 0,
      duration: null,
    };
    const creature = (state: SheetState) =>
      creatureViews(
        state.effects,
        {
          name: alice.name,
          level: 5,
          proficiencyBonus: 3,
          limits: { summon: 1, companion: 0 },
          summonTimes: 1,
          summonTemp: 0,
          bonuses: [],
        },
        (key) => bestiary.block(key),
      )[0];
    let state: SheetState = { ...stateOf(saved), effects: [effect] };
    for (const pool of ['magicka', 'fatigue'] as const) {
      const change = { kind: 'spend' as const, pool, amount: 12 };
      const { result } = creaturePoolResult(state, creature(state), change, []);
      if ('problem' in result) throw new Error(result.problem);
      state = result.state;
    }
    await assertSucceeds(characters.savePlayState(alice.id, state));
    const after = await readCharacter(characters, alice.id);
    expect(after.effects).toMatchObject([{ magickaSpent: 12, fatigueSpent: 12 }]);
    expect(creature(stateOf(after)).stats!.pools.collapsed).toBe(true);
  });

  it('leaving the order takes them along', async () => {
    const { campaign, alice, bob } = await party();
    await addCreature(campaign.id, alice, view(alice, 'x'));
    const creatures = creaturesInOrder(await entriesOf(campaign.id), alice.id).map((c) => c.id);
    await assertSucceeds(initiative.remove(campaign.id, alice.id, 'character', creatures));
    expect(await ids(campaign.id)).toEqual([bob.id]);
  });

  it('refuses a wrong name, colour, number, id, field, or a bar above 100', async () => {
    const { campaign, alice } = await party();
    const [{ id, ...good }] = creatureEntries(await entriesOf(campaign.id), alice, [
      view(alice, 'x'),
    ]);
    const write = async (change: Record<string, unknown>, at = id) =>
      setDoc(await entryRef(campaign.id, at), {
        kind: 'creature',
        ...good,
        updatedAt: serverTimestamp(),
        ...change,
      });
    await assertFails(write({ name: 'Scamp (Vivec)' }));
    await assertFails(write({ name: 'Boss', creature: 'Scamp' }));
    await assertFails(write({ color: 'purple' }));
    await assertFails(write({ color: 7 }));
    await assertFails(write({ value: 200 }));
    await assertFails(write({ bar: 101 }));
    await assertFails(write({ bar: 12.5 }));
    await assertFails(write({ health: 12 }));
    await assertFails(write({}, `${alice.id}`));
    await assertFails(write({}, 'x'));
    await assertFails(write({ updatedAt: new Date(0) }));
    await assertSucceeds(write({}));
    await assertFails(
      updateDoc(await entryRef(campaign.id, id), {
        creature: 'Dremora',
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("only without an encounter or after leaving it isn't added", async () => {
    const { campaign, alice } = await party();
    const list = await entriesOf(campaign.id);
    signInAs(DM);
    await initiative.endEncounter(campaign.id);
    signInAs(ALICE);
    const add = creatureEntries(list, alice, [view(alice, 'x')]);
    await assertFails(initiative.writeCreatures(campaign.id, { add, bars: [], remove: [] }));
  });
});

describe('others', () => {
  it("another player can't add, change or remove them, nor add one for someone else", async () => {
    const { campaign, alice, bob } = await party();
    const id = await addCreature(campaign.id, alice, view(alice, 'x'));
    for (const other of [BOB, MALLORY]) {
      signInAs(other);
      await assertFails(
        initiative.writeCreatures(campaign.id, { add: [], bars: [{ id, bar: 1 }], remove: [] }),
      );
      await assertFails(deleteDoc(await entryRef(campaign.id, id)));
    }
    signInAs(BOB);
    const list = await entriesOf(campaign.id);
    const forged = creatureEntries(list, alice, [view(alice, 'y')]);
    await assertFails(
      initiative.writeCreatures(campaign.id, { add: forged, bars: [], remove: [] }),
    );
    const asBob = forged.map((e) => ({ ...e, ownerId: BOB }));
    await assertFails(initiative.writeCreatures(campaign.id, { add: asBob, bars: [], remove: [] }));
    // Under his own id, but for Alice's character.
    const mixed = asBob.map((e) => ({ ...e, id: `${bob.id}~y` }));
    await assertFails(initiative.writeCreatures(campaign.id, { add: mixed, bars: [], remove: [] }));
    await assertSucceeds(addCreature(campaign.id, bob, view(bob, 'z')));
  });

  it('the DM moves and removes them, but changes neither bar nor name, and adds none', async () => {
    const { campaign, alice, bob } = await party();
    const id = await addCreature(campaign.id, alice, view(alice, 'x'));
    signInAs(DM);
    // The owner takes it along.
    await assertSucceeds(
      initiative.update(campaign.id, moveChanges(await entriesOf(campaign.id), alice.id, 2)),
    );
    expect(await ids(campaign.id)).toEqual([bob.id, alice.id, id]);
    await assertSucceeds(
      initiative.update(campaign.id, moveChanges(await entriesOf(campaign.id), id, 0)),
    );
    expect(await ids(campaign.id)).toEqual([id, bob.id, alice.id]);
    const ref = await entryRef(campaign.id, id);
    await assertFails(updateDoc(ref, { bar: 1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { name: 'Boss', updatedAt: serverTimestamp() }));
    await assertFails(addCreature(campaign.id, alice, view(alice, 'y')));
    await assertSucceeds(initiative.remove(campaign.id, id, 'creature'));
    expect(await ids(campaign.id)).toEqual([bob.id, alice.id]);
  });

  it('a number typed by the DM keeps the player from moving it, not their creatures', async () => {
    const { campaign, alice } = await party();
    signInAs(DM);
    const plan = dmCharacterEntry(
      await entriesOf(campaign.id),
      {
        characterId: alice.id,
        ownerId: ALICE,
        name: alice.name,
      },
      18,
    );
    await initiative.setCharacterEntry(campaign.id, plan.entry, plan.changes);
    signInAs(ALICE);
    await assertSucceeds(addCreature(campaign.id, alice, view(alice, 'x')));
  });

  it('leaving the campaign, being removed and deleting the character clear them', async () => {
    const { campaign, alice, bob } = await party();
    await addCreature(campaign.id, alice, view(alice, 'x'));
    await assertSucceeds(campaigns.leave(await readCharacter(characters, alice.id), null));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(1);
    signInAs(BOB);
    await addCreature(campaign.id, bob, view(bob, 'x'));
    signInAs(DM);
    await assertSucceeds(
      campaigns.removeMember((await campaigns.get(campaign.id))!, BOB, 'removed'),
    );
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
  });

  it('deleting the character clears them', async () => {
    const { campaign, alice } = await party();
    await addCreature(campaign.id, alice, view(alice, 'x'));
    await addCreature(campaign.id, alice, view(alice, 'y'));
    await assertSucceeds(characters.deleteCharacter(await readCharacter(characters, alice.id)));
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(1);
  });
});
