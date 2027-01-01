/**
 * Prepared encounters: the campaign's list (campaigns/{id}/prepared), the DM's library
 * (users/{uid}/encounters) and what was loaded (campaigns/{id}/encounterDm/current). Written
 * through the app's PreparedBackend, and loaded with the app's own runLoad through the real
 * InitiativeBackend, so what the DM screen writes is exactly what the rules accept.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import classesJson from '../public/data/classes.json';
import creaturesJson from '../public/data/creatures.json';
import racesJson from '../public/data/races.json';
import skillsJson from '../public/data/skills.json';
import { revealUpdate } from '../src/app/campaigns/enemy-actions';
import { publicName, sortedEntries } from '../src/app/campaigns/initiative-order';
import { runLoad } from '../src/app/campaigns/load-prepared';
import { bestiaryBook, NpcRaceData } from '../src/app/campaigns/npc-race';
import {
  copyOf,
  LoadChoice,
  loadSteps,
  resolveEnemies,
} from '../src/app/campaigns/prepared-encounters';
import {
  CreaturesData,
  EnemyDetails,
  InitiativeEntry,
  PreparedEncounter,
  PreparedEncounterData,
  PreparedEnemy,
  WithId,
} from '../src/app/models';
import { rollCreatureInitiative } from '../src/app/rules/creature-initiative';
import { CharacterBackend } from '../src/app/services/character-backend';
import { InitiativeBackend } from '../src/app/services/initiative-backend';
import { PreparedBackend, PreparedPlace } from '../src/app/services/prepared-backend';
import { BOB, campaigns, createCampaign, DM, join } from './campaign-fixtures';
import { closeAll, countAsAdmin, emulatorFirebase, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, MALLORY } from './fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const characters = new CharacterBackend();
const initiative = new InitiativeBackend();
const prepared = new PreparedBackend();
const db = () => emulatorFirebase.firestore();
const book = bestiaryBook(
  creaturesJson as unknown as CreaturesData,
  {
    races: racesJson,
    classes: classesJson,
    skills: skillsJson,
  } as unknown as NpcRaceData,
);
const bestiary = book.entries;
const racer = bestiary.find((e) => e.key === 'creature:cliff-racer')!;
const ghoul = bestiary.find((e) => e.key === 'creature:ash-ghoul')!;

beforeEach(resetDatabase);
afterAll(closeAll);

const enemy = (s = racer, name: string | null = null, shown = false): PreparedEnemy => ({
  sourceKey: s.key,
  baseName: s.name,
  color: s.color,
  name,
  shown,
});

const AMBUSH: PreparedEncounterData = {
  name: 'Ambush at the Foyada',
  notes: 'They wait on the ridge. Loot: 40 gold.',
  enemies: [enemy(racer, 'Racer Matriarch', true), enemy(), enemy(), enemy(ghoul)],
};

/** A campaign run by the DM with Alice in it; signed in as the DM. */
async function campaignWithAlice() {
  const campaign = await createCampaign();
  signInAs(ALICE);
  const alice = await createActiveCharacter(characters, {}, ALICE);
  await join(alice, campaign.id);
  signInAs(DM);
  return { campaign, alice };
}

async function read(place: PreparedPlace, id: string) {
  const path =
    'campaignId' in place
      ? ['campaigns', place.campaignId, 'prepared', id]
      : ['users', place.uid, 'encounters', id];
  return getDoc(doc(await db(), path[0], ...path.slice(1)));
}

/** Writes raw data (to try shapes the app never sends). */
async function rawSet(place: PreparedPlace, id: string, data: Record<string, unknown>) {
  const path =
    'campaignId' in place
      ? (['campaigns', place.campaignId, 'prepared', id] as const)
      : (['users', place.uid, 'encounters', id] as const);
  return setDoc(doc(await db(), path[0], ...path.slice(1)), data);
}

const valid = (over: Record<string, unknown> = {}) => ({
  name: 'Ambush',
  notes: '',
  enemies: [enemy()],
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});

describe("campaign encounters: the DM's only", () => {
  it('the DM creates, reads, edits, duplicates and deletes them', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const id = await assertSucceeds(prepared.create(here, AMBUSH));
    await assertSucceeds(prepared.update(here, id, { ...AMBUSH, notes: 'Changed' }));
    const list = await prepared.list(here);
    expect(list.map((p) => [p.name, p.notes, p.enemies.length])).toEqual([
      ['Ambush at the Foyada', 'Changed', 4],
    ]);
    await assertSucceeds(prepared.create(here, copyOf(list[0], 'Ambush (copy)')));
    await assertSucceeds(prepared.delete(here, id));
    expect((await prepared.list(here)).map((p) => p.name)).toEqual(['Ambush (copy)']);
  });

  it('members, other users, another DM and unverified users read and write nothing', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const id = await prepared.create(here, AMBUSH);
    const other = await createCampaign('XYZ789', {}, MALLORY);
    for (const [who, verified] of [
      [ALICE, true],
      [BOB, true],
      [MALLORY, true],
      [DM, false],
    ] as const) {
      signInAs(who, verified);
      await assertFails(read(here, id));
      await assertFails(prepared.list(here));
      await assertFails(prepared.create(here, AMBUSH));
      await assertFails(prepared.update(here, id, AMBUSH));
      await assertFails(prepared.delete(here, id));
    }
    // The DM of another campaign can't put one into this campaign either.
    signInAs(MALLORY);
    await assertSucceeds(prepared.create({ campaignId: other.id }, AMBUSH));
    await assertFails(prepared.create(here, AMBUSH));
  });

  it('refuses bad shapes and sizes', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await assertSucceeds(
      rawSet(here, 'ok', valid({ name: 'x'.repeat(60), notes: 'n'.repeat(5000) })),
    );
    await assertSucceeds(rawSet(here, 'none', valid({ enemies: [] })));
    await assertSucceeds(rawSet(here, 'fifty', valid({ enemies: Array(50).fill(enemy()) })));
    const bad: Record<string, unknown>[] = [
      { name: '' },
      { name: 'x'.repeat(61) },
      { name: 5 },
      { notes: 'n'.repeat(5001) },
      { notes: null },
      { enemies: Array(51).fill(enemy()) },
      { enemies: 'many' },
      { enemies: [{ ...enemy(), extra: 1 }] },
      { enemies: [{ ...enemy(), shown: 'yes' }] },
      { enemies: [{ ...enemy(), name: '' }] },
      { enemies: [{ ...enemy(), name: 'n'.repeat(61) }] },
      { enemies: [{ ...enemy(), sourceKey: '' }] },
      { enemies: [{ ...enemy(), color: 'purple' }] },
      { enemies: [{ ...enemy(), color: 3 }] },
      { initiative: 17 },
      { createdAt: new Date(2020, 0, 1) },
      { updatedAt: new Date(2020, 0, 1) },
    ];
    for (const over of bad) await assertFails(rawSet(here, 'bad', valid(over)));
  });

  it("saves each enemy's colour key; older enemies without one still load and save", async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    expect((await prepared.list(here))[0].enemies.map((e) => e.color)).toEqual([
      racer.color,
      racer.color,
      racer.color,
      ghoul.color,
    ]);
    expect(racer.color).toBe('beasts');
    await assertSucceeds(
      rawSet(here, 'unknown', valid({ enemies: [{ ...enemy(), color: null }] })),
    );
    // An encounter saved before colours existed: the four old keys only.
    const { color: _, ...old } = enemy();
    await assertSucceeds(rawSet(here, 'old', valid({ enemies: [old, old] })));
    const before = (await prepared.list(here)).find((p) => p.id === 'old')!;
    expect(before.enemies.map((e) => e.color)).toEqual([null, null]);
    // Copies and edits through the app write the key (null until the editor fills it in).
    await assertSucceeds(prepared.create(here, copyOf(before, 'Old (copy)')));
    await assertSucceeds(
      prepared.update(here, 'old', {
        ...before,
        enemies: before.enemies.map((e) => ({ ...e, color: racer.color })),
      }),
    );
    const after = (await prepared.list(here)).find((p) => p.id === 'old')!;
    expect(after.enemies.map((e) => e.color)).toEqual(['beasts', 'beasts']);
  });

  it('keeps createdAt on edits', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const id = await prepared.create(here, AMBUSH);
    const ref = doc(await db(), 'campaigns', campaign.id, 'prepared', id);
    // Right after the create, the emulator can give the update the same request.time, so
    // "createdAt = now" would equal the old value: wait a moment first.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await assertFails(
      updateDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref, { name: 'Changed' })); // updatedAt must be stamped
  });

  it("can't be written while the campaign is being deleted (deleting still works)", async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const id = await prepared.create(here, AMBUSH);
    // The first step of deleteCampaign: 'deleting' and the code gone, in one batch.
    const batch = writeBatch(await db());
    batch.update(doc(await db(), 'campaigns', campaign.id), {
      status: 'deleting',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(await db(), 'joinCodes', campaign.joinCode));
    await batch.commit();
    await assertFails(prepared.create(here, AMBUSH));
    await assertFails(prepared.update(here, id, AMBUSH));
    await assertSucceeds(prepared.delete(here, id));
  });

  it('deleting the campaign deletes its prepared encounters and what was loaded', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    await prepared.create(here, { ...AMBUSH, name: 'Second' });
    await load(campaign.id, (await prepared.list(here))[0], null);
    expect(await countAsAdmin(`campaigns/${campaign.id}/encounterDm/current`)).toBe(1);
    await assertSucceeds(campaigns.deleteCampaign(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/prepared`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}/encounterDm/current`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}/initiative`)).toBe(0);
    expect(await countAsAdmin(`campaigns/${campaign.id}`)).toBe(0);
  });
});

describe("the DM's library: the owner's only", () => {
  it('the owner creates, reads, edits and deletes; nobody else reads or writes it', async () => {
    signInAs(DM);
    const mine = { uid: DM };
    const id = await assertSucceeds(prepared.create(mine, AMBUSH));
    await assertSucceeds(prepared.update(mine, id, { ...AMBUSH, name: 'Renamed' }));
    expect((await prepared.list(mine)).map((p) => p.name)).toEqual(['Renamed']);
    for (const [who, verified] of [
      [ALICE, true],
      [DM, false],
    ] as const) {
      signInAs(who, verified);
      await assertFails(read(mine, id));
      await assertFails(prepared.list(mine));
      await assertFails(prepared.create(mine, AMBUSH));
      await assertFails(prepared.update(mine, id, AMBUSH));
      await assertFails(prepared.delete(mine, id));
    }
    signInAs(DM);
    await assertSucceeds(prepared.delete(mine, id));
  });

  it('refuses bad shapes there too', async () => {
    signInAs(DM);
    await assertSucceeds(rawSet({ uid: DM }, 'ok', valid()));
    await assertFails(rawSet({ uid: DM }, 'bad', valid({ enemies: Array(51).fill(enemy()) })));
    await assertFails(rawSet({ uid: DM }, 'bad', valid({ name: '' })));
    await assertFails(rawSet({ uid: DM }, 'bad', valid({ notes: 'n'.repeat(5001) })));
  });

  it('copies between library and campaign are separate documents', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const mine = { uid: DM };
    const libId = await prepared.create(mine, AMBUSH);
    const [libItem] = await prepared.list(mine);
    const campId = await prepared.create(here, copyOf(libItem));
    await prepared.update(here, campId, { ...copyOf(libItem), notes: 'Only in the campaign' });
    expect((await prepared.list(mine))[0].notes).toBe(AMBUSH.notes);
    // Save to library: a campaign one copied back.
    const [campItem] = await prepared.list(here);
    await prepared.create(mine, copyOf(campItem, 'From the campaign'));
    expect((await prepared.list(mine)).map((p) => p.name).sort()).toEqual([
      'Ambush at the Foyada',
      'From the campaign',
    ]);
    await prepared.delete(mine, libId);
    expect(await prepared.list(here)).toHaveLength(1);
  });

  it("account deletion's step deletes the whole library", async () => {
    signInAs(DM);
    for (let i = 0; i < 3; i++) await prepared.create({ uid: DM }, { ...AMBUSH, name: `E${i}` });
    await assertSucceeds(prepared.deleteAll({ uid: DM }));
    expect(await countAsAdmin(`users/${DM}/encounters`)).toBe(0);
  });
});

// -----------------------------------------------------------------------------------------
// Loading, through the existing initiative writes
// -----------------------------------------------------------------------------------------

async function entriesOf(campaignId: string): Promise<WithId<InitiativeEntry>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'initiative'));
  return sortedEntries(snapshot.docs.map((d) => ({ ...(d.data() as InitiativeEntry), id: d.id })));
}

async function detailsOf(campaignId: string): Promise<WithId<EnemyDetails>[]> {
  const snapshot = await getDocs(collection(await db(), 'campaigns', campaignId, 'enemies'));
  return snapshot.docs.map((d) => ({ ...(d.data() as EnemyDetails), id: d.id }));
}

async function encounterOf(campaignId: string) {
  return getDoc(doc(await db(), 'campaigns', campaignId, 'encounter', 'current'));
}

async function loadedOf(campaignId: string) {
  return (await getDoc(doc(await db(), 'campaigns', campaignId, 'encounterDm', 'current'))).get(
    'loaded',
  ) as { preparedId: string; name: string }[] | undefined;
}

/** The DM screen's Load (signed in as the DM), with every d20 showing 11. */
async function load(campaignId: string, item: WithId<PreparedEncounter>, choice: LoadChoice) {
  signInAs(DM);
  const running = (await encounterOf(campaignId)).exists();
  const resolved = resolveEnemies(item.enemies, book.entry);
  if ('problem' in resolved) throw new Error(resolved.problem);
  return runLoad(initiative, {
    campaignId,
    prepared: item,
    steps: loadSteps(running, choice),
    sources: resolved.sources,
    current: {
      entries: running ? await entriesOf(campaignId) : [],
      details: running ? await detailsOf(campaignId) : [],
      lastEnemyNo: ((await encounterOf(campaignId)).get('lastEnemyNo') as number) ?? 0,
      loaded: (running && (await loadedOf(campaignId))) || [],
    },
    roll: (s) => rollCreatureInitiative(s, () => 0.5),
  });
}

describe('loading a prepared encounter', () => {
  it('NPC templates with a race: saved, copied, loaded, damaged and revealed', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    const orc = book.entry('npc:guard:1:orc:female')!;
    // The longest name there is.
    const long = book.entry('npc:ordinator:1:high-elf:male')!;
    const gate = {
      name: 'Gate',
      notes: '',
      enemies: [enemy(orc), enemy(orc, null, true), enemy(long)],
    };
    await assertSucceeds(prepared.create({ uid: DM }, gate));
    const [library] = await prepared.list({ uid: DM });
    await assertSucceeds(prepared.create(here, copyOf(library)));
    const [item] = await prepared.list(here);
    expect(item.enemies.map((e) => e.sourceKey)).toEqual([orc.key, orc.key, long.key]);
    await assertSucceeds(load(campaign.id, item, null));
    const details = await detailsOf(campaign.id);
    const first = details.find((d) => d.name === 'Orc Guard 1')!;
    expect(first).toMatchObject({ sourceKey: orc.key, health: orc.health, maxHealth: orc.health });
    expect(details.map((d) => d.name).sort()).toEqual([long.name, 'Orc Guard 1', 'Orc Guard 2']);
    const context = { bestiaryHealth: orc.health, color: orc.color };
    await assertSucceeds(
      initiative.changeEnemy(campaign.id, first.id, (now) => revealUpdate(now, context, true)),
    );
    const entries = await entriesOf(campaign.id);
    expect(entries.map((e) => publicName(e, entries)).sort()).toEqual(
      expect.arrayContaining(['Orc Guard 1', 'Orc Guard 2']),
    );
  });

  it('with nothing running: starts it with the enemies rolled, numbered, hidden or shown', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    const [item] = await prepared.list(here);
    await assertSucceeds(load(campaign.id, item, null));
    const details = await detailsOf(campaign.id);
    expect(details.map((d) => d.name).sort()).toEqual(
      ['Cliff Racer 1', 'Cliff Racer 2', ghoul.name, 'Racer Matriarch'].sort(),
    );
    expect((await encounterOf(campaign.id)).get('lastEnemyNo')).toBe(4);
    expect(await loadedOf(campaign.id)).toEqual([{ preparedId: item.id, name: item.name }]);
    // Full magicka and fatigue: nothing stored, nothing on the public entries.
    for (const d of details) {
      expect(d).not.toHaveProperty('magickaSpent');
      expect(d).not.toHaveProperty('fatigueSpent');
    }
    for (const e of await entriesOf(campaign.id)) expect(e).not.toHaveProperty('collapsed');

    // Alice sees the order: the Matriarch by name (shown), the others as "Enemy N".
    signInAs(ALICE);
    const entries = await entriesOf(campaign.id);
    expect(entries.map((e) => publicName(e, entries)).sort()).toEqual(
      ['Enemy 2', 'Enemy 3', 'Enemy 4', 'Racer Matriarch'].sort(),
    );
    // Players read neither the details, what was loaded, nor the prepared encounter.
    await assertFails(detailsOf(campaign.id));
    await assertFails(getDoc(doc(await db(), 'campaigns', campaign.id, 'encounterDm', 'current')));
    await assertFails(read(here, item.id));

    // The prepared encounter is unchanged, so it can be run again.
    signInAs(DM);
    const [after] = await prepared.list(here);
    expect({ name: after.name, notes: after.notes, enemies: after.enemies }).toEqual(AMBUSH);
  });

  it('Replace ends the current one (the same cleanup as End) and starts the new one', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    await prepared.create(here, { name: 'Reinforcements', notes: '', enemies: [enemy(ghoul)] });
    const list = await prepared.list(here);
    const ambush = list.find((p) => p.name === AMBUSH.name)!;
    const second = list.find((p) => p.name === 'Reinforcements')!;
    await load(campaign.id, ambush, null);
    await assertSucceeds(load(campaign.id, second, 'replace'));
    const details = await detailsOf(campaign.id);
    expect(details.map((d) => d.name)).toEqual([ghoul.name]);
    const entries = await entriesOf(campaign.id);
    expect(entries.map((e) => e.kind === 'enemy' && e.enemyNo)).toEqual([1]);
    expect((await encounterOf(campaign.id)).get('lastEnemyNo')).toBe(1);
    expect(await loadedOf(campaign.id)).toEqual([{ preparedId: second.id, name: second.name }]);
  });

  it('Add brings reinforcements: numbers continue (never reused), custom names kept', async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    const [item] = await prepared.list(here);
    await load(campaign.id, item, null);
    // The DM removes one enemy (number 4): it is never given again.
    signInAs(DM);
    const four = (await entriesOf(campaign.id)).find((e) => e.kind === 'enemy' && e.enemyNo === 4)!;
    await initiative.remove(campaign.id, four.id, 'enemy');
    await assertSucceeds(load(campaign.id, item, 'add'));
    const entries = await entriesOf(campaign.id);
    const numbers = entries.map((e) => (e.kind === 'enemy' ? e.enemyNo : 0)).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 5, 6, 7, 8]);
    expect((await encounterOf(campaign.id)).get('lastEnemyNo')).toBe(8);
    const names = (await detailsOf(campaign.id)).map((d) => d.name).sort();
    expect(names).toEqual(
      [
        'Cliff Racer 1',
        'Cliff Racer 2',
        'Cliff Racer 3',
        'Cliff Racer 4',
        'Racer Matriarch',
        'Racer Matriarch',
        ghoul.name,
      ].sort(),
    );
    // Loaded twice: listed once.
    expect((await loadedOf(campaign.id))!.map((l) => l.name)).toEqual([item.name]);
  });

  it("players can't write what was loaded; End clears it", async () => {
    const { campaign } = await campaignWithAlice();
    const here = { campaignId: campaign.id };
    await prepared.create(here, AMBUSH);
    const [item] = await prepared.list(here);
    await load(campaign.id, item, null);
    signInAs(ALICE);
    const ref = doc(await db(), 'campaigns', campaign.id, 'encounterDm', 'current');
    await assertFails(setDoc(ref, { loaded: [], updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(ref));
    signInAs(DM);
    await assertFails(
      setDoc(ref, {
        loaded: Array(11).fill({ preparedId: 'p', name: 'n' }),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(await db(), 'campaigns', campaign.id, 'encounterDm', 'other'), {
        loaded: [],
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(initiative.endEncounter(campaign.id));
    expect(await countAsAdmin(`campaigns/${campaign.id}/encounterDm/current`)).toBe(0);
  });
});
