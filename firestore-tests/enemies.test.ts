/**
 * Campaigns, part 5: enemies' Health, states and conditions, and the DM's recent rolls.
 * Written through the app's InitiativeBackend (changeEnemy's transaction, addRoll) with the
 * app's own builders (campaigns/enemy-actions.ts), so what the DM screen writes is what the
 * rules accept, and what players can read never carries the real Health.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import creaturesJson from '../public/data/creatures.json';
import rulesJson from '../public/data/rules.json';
import { bestiaryEntries, BestiaryEntry } from '../src/app/campaigns/bestiary';
import { addEnemies } from '../src/app/campaigns/encounter-actions';
import {
  addConditionUpdate,
  damageUpdate,
  EnemyContext,
  healUpdate,
  poolUpdate,
  revealUpdate,
  ZeroChoice,
} from '../src/app/campaigns/enemy-actions';
import { runLoad } from '../src/app/campaigns/load-prepared';
import { sortedEntries } from '../src/app/campaigns/initiative-order';
import { statBlockOf } from '../src/app/campaigns/stat-block';
import {
  ConditionRule,
  CreaturesData,
  DmRoll,
  EnemyDetails,
  InitiativeEntry,
  WithId,
} from '../src/app/models';
import { PoolChange } from '../src/app/rules/creature-pools';
import { enemyDefenses } from '../src/app/rules/enemy-health';
import { rollCreatureInitiative } from '../src/app/rules/creature-initiative';
import { CharacterBackend } from '../src/app/services/character-backend';
import { InitiativeBackend } from '../src/app/services/initiative-backend';
import { BOB, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY } from './fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const initiative = new InitiativeBackend();
const db = () => emulatorFirebase.firestore();
const data = creaturesJson as unknown as CreaturesData;
const bestiary = bestiaryEntries(data);
const ghost = bestiary.find((e) => e.key === 'creature:ancestral-ghost')!;
const ghostBlock = data.creatures.find((c) => c.id === 'ancestral-ghost')!;
const ctx: EnemyContext = { bestiaryHealth: ghost.health, color: ghost.color };

beforeEach(resetDatabase);
afterAll(closeAll);

async function entriesOf(campaignId: string): Promise<WithId<InitiativeEntry>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'initiative'));
  return sortedEntries(snapshot.docs.map((d) => ({ ...(d.data() as InitiativeEntry), id: d.id })));
}

async function detailsOf(campaignId: string): Promise<WithId<EnemyDetails>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'enemies'));
  return snapshot.docs.map((d) => ({ ...(d.data() as EnemyDetails), id: d.id }));
}

/** Alice in the DM's campaign, an encounter running, `count` ghosts; signed in as the DM. */
async function fight(count = 1, source: BestiaryEntry = ghost) {
  const campaign = await createCampaign();
  signInAs(ALICE);
  const alice = await createActiveCharacter(characters, {}, ALICE);
  await join(alice, campaign.id);
  signInAs(DM);
  await initiative.startEncounter(campaign.id);
  const ids = await Promise.all(Array.from({ length: count }, () => initiative.newId(campaign.id)));
  const plan = addEnemies({
    entries: [],
    details: [],
    source,
    rolls: ids.map((_, i) => 10 + i),
    ids,
    lastEnemyNo: 0,
  });
  await initiative.addEnemies(campaign.id, plan.enemies, plan.changes, plan.lastEnemyNo);
  return { campaign, alice, ids };
}

const damage =
  (amount: number, zero: ZeroChoice | null = null, normalWeapon = true) =>
  (now: Parameters<typeof damageUpdate>[0]) =>
    damageUpdate(now, ctx, {
      amount,
      type: 'physical',
      normalWeapon,
      defenses: enemyDefenses(ghostBlock),
      zero,
    });

const enemyDoc = async (campaignId: string, id: string) =>
  doc(await db(), 'campaigns', campaignId, 'enemies', id);
const entryDoc = async (campaignId: string, id: string) =>
  doc(await db(), 'campaigns', campaignId, 'initiative', id);

/** An enemy as it was written before part 5: no Health fields at all. */
async function olderEnemy(campaignId: string): Promise<string> {
  const id = await initiative.newId(campaignId);
  const batch = writeBatch(await db());
  batch.update(doc(await db(), 'campaigns', campaignId, 'encounter', 'current'), {
    lastEnemyNo: 1,
    updatedAt: serverTimestamp(),
  });
  batch.set(await entryDoc(campaignId, id), {
    kind: 'enemy',
    name: null,
    enemyNo: 1,
    value: 5,
    order: 1024,
    updatedAt: serverTimestamp(),
  });
  batch.set(await enemyDoc(campaignId, id), {
    name: 'Ancestral Ghost',
    baseName: 'Ancestral Ghost',
    sourceKey: ghost.key,
    initiativeMod: 2,
    advantage: false,
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(batch.commit());
  return id;
}

describe('enemy Health', () => {
  it('starts at the Bestiary Health; players read only the bar', async () => {
    const { campaign, ids } = await fight();
    const [d] = await detailsOf(campaign.id);
    expect(d).toMatchObject({ health: 18, maxHealth: 18, state: 'alive', conditions: [] });
    signInAs(ALICE);
    const [e] = await entriesOf(campaign.id);
    expect(e).toMatchObject({
      kind: 'enemy',
      name: null,
      bar: 100,
      state: 'alive',
      conditions: [],
      color: null,
    });
    for (const key of ['health', 'maxHealth', 'sourceKey', 'baseName'])
      expect(key in e).toBe(false);
    await assertFails(getDoc(await enemyDoc(campaign.id, ids[0])));
  });

  it('the DM deals damage through the defenses and heals, in a transaction', async () => {
    const { campaign, ids } = await fight();
    // Resists physical damage from normal weapons: 9 → 4.
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], damage(9)));
    let [d] = await detailsOf(campaign.id);
    expect(d.health).toBe(14);
    expect(((await entriesOf(campaign.id))[0] as { bar?: number }).bar).toBe(78);
    // A silver weapon bypasses it.
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], damage(9, null, false)));
    [d] = await detailsOf(campaign.id);
    expect(d.health).toBe(5);
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) => healUpdate(now, ctx, 100)),
    );
    [d] = await detailsOf(campaign.id);
    expect(d.health).toBe(18);
  });

  it('two damage writes in a row both count, also when they run at the same time', async () => {
    const { campaign, ids } = await fight();
    await initiative.changeEnemy(campaign.id, ids[0], damage(4, null, false));
    await initiative.changeEnemy(campaign.id, ids[0], damage(4, null, false));
    expect((await detailsOf(campaign.id))[0].health).toBe(10);
    // Two tabs at once: the transaction runs again for the one that lost the race.
    await Promise.all([
      initiative.changeEnemy(campaign.id, ids[0], damage(3, null, false)),
      initiative.changeEnemy(campaign.id, ids[0], damage(3, null, false)),
    ]);
    const [d] = await detailsOf(campaign.id);
    expect(d.health).toBe(4);
    expect(((await entriesOf(campaign.id))[0] as { bar?: number }).bar).toBe(
      Math.ceil((4 * 100) / 18),
    );
  });

  it('at 0: kept as dead or unconscious (players see the mark), or removed', async () => {
    const { campaign, ids } = await fight(3);
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], damage(99, 'dead', false)));
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[1], damage(99, 'unconscious', false)),
    );
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[2], damage(99, 'remove', false)));
    signInAs(ALICE);
    const entries = await entriesOf(campaign.id);
    const marks = Object.fromEntries(
      entries.map((e) => [e.id, e.kind === 'enemy' ? [e.bar, e.state] : null]),
    );
    expect(marks).toEqual({ [ids[0]]: [0, 'dead'], [ids[1]]: [0, 'unconscious'] });
    signInAs(DM);
    expect((await detailsOf(campaign.id)).map((d) => d.id).sort()).toEqual([ids[0], ids[1]].sort());
    // Without the DM's answer nothing is written.
    await expect(initiative.changeEnemy(campaign.id, ids[0], damage(1))).rejects.toThrow(
      /0 Health/,
    );
    // Healing above 0 clears the mark.
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) => healUpdate(now, ctx, 3)),
    );
    expect((await detailsOf(campaign.id)).find((d) => d.id === ids[0])).toMatchObject({
      health: 3,
      state: 'alive',
    });
  });

  it('conditions are DM only while hidden, and public with the colour once revealed', async () => {
    const { campaign, ids } = await fight();
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) =>
        addConditionUpdate(
          now,
          ctx,
          { id: 'prone', source: 'Shield bash', duration: '1 round' },
          'Prone',
        ),
      ),
    );
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0]).toMatchObject({ conditions: [], color: null });
    signInAs(DM);
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) => revealUpdate(now, ctx, true)),
    );
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0]).toMatchObject({
      name: 'Ancestral Ghost',
      color: 'undead',
      conditions: [{ id: 'prone', source: 'Shield bash', duration: '1 round' }],
    });
    signInAs(DM);
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) => revealUpdate(now, ctx, false)),
    );
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0]).toMatchObject({
      name: null,
      conditions: [],
      color: null,
    });
  });

  it('older enemies (no Health fields) get theirs with the first change', async () => {
    const { campaign } = await fight(0);
    const id = await olderEnemy(campaign.id);
    await assertSucceeds(initiative.changeEnemy(campaign.id, id, damage(4, null, false)));
    expect((await detailsOf(campaign.id))[0]).toMatchObject({
      health: 14,
      maxHealth: 18,
      state: 'alive',
    });
  });

  it('older enemies can also spend first', async () => {
    const { campaign } = await fight(0);
    const id = await olderEnemy(campaign.id);
    const block = statBlockOf(data, ghost.key)!;
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, id, (now) =>
        poolUpdate(now, ctx, block, { kind: 'spend', pool: 'fatigue', amount: 1 }, []),
      ),
    );
    expect((await detailsOf(campaign.id))[0]).toMatchObject({ health: 18, fatigueSpent: 1 });
    expect((await entriesOf(campaign.id))[0]).toMatchObject({ bar: 100, collapsed: false });
  });
});

describe('refused', () => {
  it('real Health or anything extra on the public entry', async () => {
    const { campaign, ids } = await fight();
    const ref = await entryDoc(campaign.id, ids[0]);
    await assertFails(updateDoc(ref, { health: 18, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { maxHealth: 18, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { hp: 'full', updatedAt: serverTimestamp() }));
  });

  it("a bar, state or conditions that don't mirror the details", async () => {
    const { campaign, ids } = await fight();
    const ref = await entryDoc(campaign.id, ids[0]);
    await assertFails(updateDoc(ref, { bar: 50, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { state: 'dead', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(ref, {
        conditions: [{ id: 'prone', source: null, duration: null }],
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(ref, { color: 'undead', updatedAt: serverTimestamp() }));
    // The details changing alone would leave the players' bar stale.
    await assertFails(
      updateDoc(await enemyDoc(campaign.id, ids[0]), { health: 9, updatedAt: serverTimestamp() }),
    );
  });

  it('Health above the maximum, alive at 0, a new maximum, bad conditions', async () => {
    const { campaign, ids } = await fight();
    const both = async (details: object, entry: object) => {
      const batch = writeBatch(await db());
      batch.update(await enemyDoc(campaign.id, ids[0]), {
        ...details,
        updatedAt: serverTimestamp(),
      });
      batch.update(await entryDoc(campaign.id, ids[0]), { ...entry, updatedAt: serverTimestamp() });
      return batch.commit();
    };
    await assertSucceeds(both({ health: 9 }, { bar: 50 }));
    await assertFails(both({ health: 19 }, { bar: 100 }));
    await assertFails(both({ health: 0 }, { bar: 0 }));
    await assertFails(both({ health: 0, state: 'alive' }, { bar: 0, state: 'alive' }));
    await assertFails(both({ maxHealth: 100, health: 50 }, { bar: 50 }));
    await assertFails(
      both({ conditions: [{ id: 'collapsed', source: null, duration: null }] }, {}),
    );
    await assertFails(
      both({ conditions: [{ id: 'prone', source: 'x'.repeat(61), duration: null }] }, {}),
    );
    await assertFails(
      both(
        {
          conditions: Array.from({ length: 13 }, () => ({
            id: 'prone',
            source: null,
            duration: null,
          })),
        },
        {},
      ),
    );
  });

  it('players and strangers changing enemies or reading their details', async () => {
    const { campaign, ids } = await fight();
    for (const uid of [ALICE, MALLORY]) {
      signInAs(uid);
      await assertFails(initiative.changeEnemy(campaign.id, ids[0], damage(4)));
      await assertFails(getDocs(collection(await db(), 'campaigns', campaign.id, 'enemies')));
      await assertFails(initiative.addRoll(campaign.id, { title: 'x', text: 'y', at: 1 }));
    }
    signInAs(MALLORY);
    await assertFails(getDocs(collection(await db(), 'campaigns', campaign.id, 'initiative')));
    signInAs(BOB);
    await assertFails(getDocs(collection(await db(), 'campaigns', campaign.id, 'initiative')));
  });
});

describe('magicka and fatigue', () => {
  const scamp = bestiary.find((e) => e.key === 'creature:scamp')!; // 20 magicka, 12 fatigue
  const block = statBlockOf(data, scamp.key)!;
  const conditionRules = (rulesJson as unknown as { conditions: ConditionRule[] }).conditions;
  const scampCtx: EnemyContext = { bestiaryHealth: scamp.health, color: scamp.color };
  const change = (c: PoolChange) => (now: Parameters<typeof poolUpdate>[0]) =>
    poolUpdate(now, scampCtx, block, c, conditionRules);
  const spend = (pool: 'magicka' | 'fatigue', amount: number) =>
    change({ kind: 'spend', pool, amount });

  it('two payments in a row and at the same time all count; never more than is left', async () => {
    const { campaign, ids } = await fight(1, scamp);
    const pay = change({
      kind: 'pay',
      cost: { label: 'Fireball', pool: 'magicka', amount: 4, block: false, free: null },
    });
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], pay));
    await assertSucceeds(
      Promise.all([
        initiative.changeEnemy(campaign.id, ids[0], pay),
        initiative.changeEnemy(campaign.id, ids[0], pay),
      ]),
    );
    expect((await detailsOf(campaign.id))[0].magickaSpent).toBe(12);
    await initiative.changeEnemy(campaign.id, ids[0], pay);
    await initiative.changeEnemy(campaign.id, ids[0], pay);
    await expect(initiative.changeEnemy(campaign.id, ids[0], pay)).rejects.toThrow(/0 left/);
    expect((await detailsOf(campaign.id))[0].magickaSpent).toBe(20);
  });

  it('players read only the Collapsed mark, also of a hidden enemy', async () => {
    const { campaign, ids } = await fight(1, scamp);
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], spend('magicka', 5)));
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], spend('fatigue', 9)));
    signInAs(ALICE);
    const before = (await entriesOf(campaign.id))[0];
    expect(Object.keys(before).sort()).toEqual([
      'bar',
      'collapsed',
      'color',
      'conditions',
      'enemyNo',
      'id',
      'kind',
      'name',
      'order',
      'state',
      'updatedAt',
      'value',
    ]);
    expect(before).toMatchObject({ name: null, color: null, collapsed: false });
    await assertFails(getDoc(await enemyDoc(campaign.id, ids[0])));
    await assertFails(getDocs(collection(await db(), 'campaigns', campaign.id, 'enemies')));
    await assertFails(initiative.changeEnemy(campaign.id, ids[0], spend('fatigue', 1)));
    await assertFails(
      updateDoc(await entryDoc(campaign.id, ids[0]), {
        collapsed: true,
        updatedAt: serverTimestamp(),
      }),
    );
    signInAs(DM);
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], spend('fatigue', 3)));
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0]).toMatchObject({ name: null, collapsed: true });
    signInAs(DM);
    await assertSucceeds(initiative.changeEnemy(campaign.id, ids[0], change({ kind: 'regain' })));
    signInAs(ALICE);
    expect((await entriesOf(campaign.id))[0]).toMatchObject({ collapsed: false });
  });

  it('Health, conditions, reveal and removing keep working around the spent values', async () => {
    const { campaign, ids } = await fight(1, scamp);
    await initiative.changeEnemy(campaign.id, ids[0], spend('magicka', 5));
    await initiative.changeEnemy(campaign.id, ids[0], spend('fatigue', 12));
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) =>
        damageUpdate(now, scampCtx, {
          amount: 6,
          type: null,
          normalWeapon: false,
          defenses: block.defenses,
          zero: null,
        }),
      ),
    );
    const prone = { id: 'prone' as const, source: null, duration: null };
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) =>
        addConditionUpdate(now, scampCtx, prone, 'Prone'),
      ),
    );
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, ids[0], (now) => revealUpdate(now, scampCtx, true)),
    );
    const [d] = await detailsOf(campaign.id);
    expect(d).toMatchObject({ magickaSpent: 5, fatigueSpent: 12, health: scamp.health - 6 });
    expect((await entriesOf(campaign.id))[0]).toMatchObject({ collapsed: true, name: 'Scamp' });
    await assertSucceeds(initiative.remove(campaign.id, ids[0], 'enemy', []));
    expect(await detailsOf(campaign.id)).toEqual([]);
  });

  it('refuses numbers or a band on the public entry, bad values and a false mark', async () => {
    const { campaign, ids } = await fight(1, scamp);
    const entry = await entryDoc(campaign.id, ids[0]);
    const details = await enemyDoc(campaign.id, ids[0]);
    const now = { updatedAt: serverTimestamp() };
    for (const extra of [
      { fatigueSpent: 3 },
      { magickaSpent: 3 },
      { fatigue: 9 },
      { band: 'Weary' },
      { collapsed: 'yes' },
      // Nothing was spent.
      { collapsed: true },
    ]) {
      await assertFails(updateDoc(entry, { ...extra, ...now }));
    }
    for (const bad of [
      { fatigueSpent: -1 },
      { fatigueSpent: 1001 },
      { fatigueSpent: 1.5 },
      { magickaSpent: -1 },
      { magickaSpent: 10001 },
      { magickaSpent: '5' },
      { band: 'Weary' },
    ]) {
      await assertFails(updateDoc(details, { ...bad, ...now }));
    }
    await assertSucceeds(updateDoc(details, { fatigueSpent: 12, ...now }));
    await assertSucceeds(updateDoc(entry, { collapsed: true, ...now }));
  });

  it('a new field never stands in for a missing one', async () => {
    const { campaign, ids } = await fight(1, scamp);
    const entry = await entryDoc(campaign.id, ids[0]);
    const details = await enemyDoc(campaign.id, ids[0]);
    const now = { updatedAt: serverTimestamp() };
    for (const key of ['bar', 'color', 'conditions', 'state', 'name', 'enemyNo', 'order']) {
      await assertFails(updateDoc(entry, { [key]: deleteField(), collapsed: false, ...now }));
    }
    for (const key of ['health', 'maxHealth', 'state', 'conditions', 'name', 'sourceKey']) {
      await assertFails(
        updateDoc(details, { [key]: deleteField(), fatigueSpent: 1, magickaSpent: 1, ...now }),
      );
    }
  });
});

describe("the DM's recent rolls", () => {
  const roll = (n: number): DmRoll => ({
    title: `Roll ${n}`,
    text: `d20 (${n}) + 4 = ${n + 4}`,
    at: n,
  });
  const rollsOf = async (campaignId: string) =>
    ((await getDoc(doc(await db(), 'campaigns', campaignId, 'encounterDm', 'current'))).get(
      'rolls',
    ) ?? []) as DmRoll[];

  it('keeps the last 30, newest first, DM only', async () => {
    const { campaign } = await fight(0);
    for (let n = 1; n <= 32; n++) await assertSucceeds(initiative.addRoll(campaign.id, roll(n)));
    const rolls = await rollsOf(campaign.id);
    expect(rolls).toHaveLength(30);
    expect(rolls[0].title).toBe('Roll 32');
    signInAs(ALICE);
    await assertFails(getDoc(doc(await db(), 'campaigns', campaign.id, 'encounterDm', 'current')));
  });

  it('refuses more than 30, bad shapes, and rolls without an encounter', async () => {
    const { campaign } = await fight(0);
    const ref = doc(await db(), 'campaigns', campaign.id, 'encounterDm', 'current');
    await assertFails(
      setDoc(ref, {
        rolls: Array.from({ length: 31 }, (_, i) => roll(i)),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(ref, { rolls: [{ ...roll(1), secret: true }], updatedAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(ref, { rolls: [{ ...roll(1), text: 'x'.repeat(301) }], updatedAt: serverTimestamp() }),
    );
    await initiative.endEncounter(campaign.id);
    await assertFails(initiative.addRoll(campaign.id, roll(1)));
  });

  it('loading a prepared encounter keeps them; End clears them', async () => {
    const { campaign } = await fight(0);
    await initiative.addRoll(campaign.id, roll(1));
    await runLoad(initiative, {
      campaignId: campaign.id,
      prepared: {
        id: 'prep-1',
        name: 'Tomb',
        notes: '',
        enemies: [
          {
            sourceKey: ghost.key,
            baseName: ghost.name,
            color: ghost.color,
            name: null,
            shown: false,
          },
        ],
        createdAt: null,
        updatedAt: null,
      },
      steps: ['add'],
      sources: [ghost],
      current: { entries: [], details: [], lastEnemyNo: 0, loaded: [] },
      roll: (s) => rollCreatureInitiative(s, () => 0.5),
    });
    expect((await rollsOf(campaign.id)).map((r) => r.title)).toEqual(['Roll 1']);
    expect((await detailsOf(campaign.id))[0]).toMatchObject({ health: 18, maxHealth: 18 });
    await initiative.endEncounter(campaign.id);
    expect(await rollsOf(campaign.id)).toEqual([]);
  });
});
