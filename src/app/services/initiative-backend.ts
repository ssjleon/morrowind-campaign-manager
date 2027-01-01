/**
 * The Firestore calls for a campaign's encounter and initiative order (initiative.model.ts):
 * campaigns/{id}/encounter/current, campaigns/{id}/initiative/{entryId} and the DM-only
 * campaigns/{id}/enemies/{entryId}. Logic-free like CampaignBackend: the decisions (order
 * numbers, names, rolls) are in src/app/campaigns/ and the pages. The rules tests
 * (firestore-tests/initiative.test.ts) write through it, so every write here is exactly what
 * firestore.rules checks.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  DocumentSnapshot,
  Firestore,
  getDocs,
  onSnapshot,
  QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Transaction,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { defeatedEvent, defeatedEventId, isDefeat } from '../campaigns/journal';
import type { EnemyNow, EnemyRefusal, EnemyUpdate } from '../campaigns/enemy-actions';
import {
  CharacterEntryWrite,
  CreatureWrites,
  DM_ROLLS_KEPT,
  DmRoll,
  EnemyDetails,
  EnemyInitiativeEntry,
  Encounter,
  EntryChange,
  InitiativeEntry,
  LoadedEncounter,
  LoadedEncounters,
  NewEnemy,
  WithId,
} from '../models';
import { JOURNAL, postEvent } from './journal-backend';

const CAMPAIGNS = 'campaigns';
export const ENCOUNTER = 'encounter';
export const ENCOUNTER_ID = 'current';
export const INITIATIVE = 'initiative';
export const ENEMIES = 'enemies';
/** DM only: which prepared encounters were loaded into the running one (`current`). */
export const ENCOUNTER_DM = 'encounterDm';
/** Firestore allows 500 writes per batch; stay below it. */
const BATCH_SIZE = 450;

const encounterEvent = (event: 'encounterStarted' | 'encounterEnded') => ({
  event,
  characterId: null,
  characterName: null,
  data: {},
});

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toEntry(snapshot: QueryDocumentSnapshot<DocumentData>): WithId<InitiativeEntry> {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return { ...(data as InitiativeEntry), id: snapshot.id, updatedAt: toDate(data['updatedAt']) };
}

function toEnemy(snapshot: QueryDocumentSnapshot<DocumentData>): WithId<EnemyDetails> {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return { ...(data as EnemyDetails), id: snapshot.id, updatedAt: toDate(data['updatedAt']) };
}

@Injectable({ providedIn: 'root' })
export class InitiativeBackend {
  /** A new, unused entry id (no network). */
  async newId(campaignId: string): Promise<string> {
    return doc(collection(await firestore(), CAMPAIGNS, campaignId, INITIATIVE)).id;
  }

  /** Live: the running encounter, or null. Returns the stop. */
  watchEncounter(
    campaignId: string,
    next: (encounter: Encounter | null) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          doc(db, CAMPAIGNS, campaignId, ENCOUNTER, ENCOUNTER_ID),
          (s) => {
            const data = s.data({ serverTimestamps: 'estimate' });
            next(
              data
                ? {
                    startedAt: toDate(data['startedAt']),
                    updatedAt: toDate(data['updatedAt']),
                    // Encounters started before the counter existed: none used yet.
                    lastEnemyNo: typeof data['lastEnemyNo'] === 'number' ? data['lastEnemyNo'] : 0,
                  }
                : null,
            );
          },
          error,
        ),
      error,
    );
  }

  /** Live: the order's entries (unsorted; see sortedEntries). */
  watchEntries(
    campaignId: string,
    next: (entries: WithId<InitiativeEntry>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          collection(db, CAMPAIGNS, campaignId, INITIATIVE),
          (s) => next(s.docs.map(toEntry)),
          error,
        ),
      error,
    );
  }

  /** Live, DM only: the enemies' hidden details. */
  watchEnemies(
    campaignId: string,
    next: (enemies: WithId<EnemyDetails>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          collection(db, CAMPAIGNS, campaignId, ENEMIES),
          (s) => next(s.docs.map(toEnemy)),
          error,
        ),
      error,
    );
  }

  /** Live, DM only: the prepared encounters loaded into the running one, or null. */
  watchLoaded(
    campaignId: string,
    next: (loaded: LoadedEncounters | null) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          doc(db, CAMPAIGNS, campaignId, ENCOUNTER_DM, ENCOUNTER_ID),
          (s) => {
            const data = s.data({ serverTimestamps: 'estimate' });
            next(
              data
                ? {
                    loaded: data['loaded'] ?? [],
                    rolls: data['rolls'] ?? [],
                    updatedAt: toDate(data['updatedAt']),
                  }
                : null,
            );
          },
          error,
        ),
      error,
    );
  }

  /** DM: starts an encounter (after clearing what a failed End may have left). */
  async startEncounter(campaignId: string): Promise<void> {
    const db = await firestore();
    await this.clearOrder(db, campaignId);
    const batch = writeBatch(db);
    batch.set(doc(db, CAMPAIGNS, campaignId, ENCOUNTER, ENCOUNTER_ID), {
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastEnemyNo: 0,
    });
    postEvent(batch, db, campaignId, encounterEvent('encounterStarted'));
    await batch.commit();
  }

  /**
   * DM: ends the encounter and clears the order (repeatable). The encounter document goes
   * first, so players can't add themselves while the entries are deleted. The party Journal
   * gets its event with it, only when one was still running (not on a second try or tab).
   */
  async endEncounter(campaignId: string): Promise<void> {
    const db = await firestore();
    const ref = doc(db, CAMPAIGNS, campaignId, ENCOUNTER, ENCOUNTER_ID);
    await runTransaction(db, async (tx) => {
      if (!(await tx.get(ref)).exists()) return;
      tx.delete(ref);
      postEvent(tx, db, campaignId, encounterEvent('encounterEnded'));
    });
    await this.clearOrder(db, campaignId);
  }

  /**
   * Deletes every entry and enemy detail, and what was loaded (End, Start, deleting the
   * campaign).
   */
  private async clearOrder(db: Firestore, campaignId: string): Promise<void> {
    await deleteDoc(doc(db, CAMPAIGNS, campaignId, ENCOUNTER_DM, ENCOUNTER_ID));
    for (const name of [INITIATIVE, ENEMIES]) {
      const snapshot = await getDocs(collection(db, CAMPAIGNS, campaignId, name));
      for (let start = 0; start < snapshot.docs.length; start += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const d of snapshot.docs.slice(start, start + BATCH_SIZE)) batch.delete(d.ref);
        await batch.commit();
      }
    }
  }

  /** DM, deleting a campaign: the encounter and everything in it. */
  async deleteAll(campaignId: string): Promise<void> {
    const db = await firestore();
    await deleteDoc(doc(db, CAMPAIGNS, campaignId, ENCOUNTER, ENCOUNTER_ID));
    await this.clearOrder(db, campaignId);
  }

  /**
   * DM: adds enemies (public entries + hidden details), any renames, and the encounter's
   * raised enemy counter, in one batch. Loading a prepared encounter also writes the loaded
   * list (`loaded`, DM only) in the same batch.
   */
  async addEnemies(
    campaignId: string,
    enemies: NewEnemy[],
    changes: EntryChange[],
    lastEnemyNo: number,
    loaded: LoadedEncounter[] | null = null,
  ): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, CAMPAIGNS, campaignId, ENCOUNTER, ENCOUNTER_ID), {
      lastEnemyNo,
      updatedAt: serverTimestamp(),
    });
    for (const e of enemies) {
      batch.set(doc(db, CAMPAIGNS, campaignId, INITIATIVE, e.id), {
        kind: 'enemy',
        ...e.entry,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, CAMPAIGNS, campaignId, ENEMIES, e.id), {
        ...e.details,
        updatedAt: serverTimestamp(),
      });
    }
    this.applyChanges(db, batch, campaignId, changes);
    if (loaded) {
      // Merged, so the DM's recent rolls stay.
      batch.set(
        doc(db, CAMPAIGNS, campaignId, ENCOUNTER_DM, ENCOUNTER_ID),
        {
          loaded: loaded.map((l) => ({ preparedId: l.preparedId, name: l.name })),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
    await batch.commit();
  }

  /**
   * Writes a character's entry: the player's own roll (dmSet false), or the DM's typed number
   * (dmSet true). `changes` carry other entries' new orders (the DM renumbering).
   */
  async setCharacterEntry(
    campaignId: string,
    entry: CharacterEntryWrite,
    changes: EntryChange[] = [],
  ): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, CAMPAIGNS, campaignId, INITIATIVE, entry.characterId), {
      kind: 'character',
      ...entry,
      updatedAt: serverTimestamp(),
    });
    this.applyChanges(db, batch, campaignId, changes);
    await batch.commit();
  }

  /**
   * A player's own creatures: new ones, changed bars, gone ones. Each change is its own write, so
   * one the DM removed meanwhile (refused) doesn't stop the others.
   */
  async writeCreatures(campaignId: string, writes: CreatureWrites): Promise<void> {
    const db = await firestore();
    const ref = (id: string) => doc(db, CAMPAIGNS, campaignId, INITIATIVE, id);
    const results = await Promise.allSettled([
      ...writes.add.map(({ id, ...entry }) =>
        setDoc(ref(id), { kind: 'creature', ...entry, updatedAt: serverTimestamp() }),
      ),
      ...writes.bars.map(({ id, ...change }) =>
        updateDoc(ref(id), { ...change, updatedAt: serverTimestamp() }),
      ),
      ...writes.remove.map((id) => deleteDoc(ref(id))),
    ]);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  }

  /** Changes entries (numbers, orders, names, reveal) in one batch. */
  async update(campaignId: string, changes: EntryChange[]): Promise<void> {
    if (!changes.length) return;
    const db = await firestore();
    const batch = writeBatch(db);
    this.applyChanges(db, batch, campaignId, changes);
    await batch.commit();
  }

  /**
   * Removes an entry (and an enemy's details; `creatures`: a character's creatures, which go
   * with it). A player removes only their own. An enemy
   * removed at 0 Health counts as defeated, unless the Journal already says so.
   */
  async remove(
    campaignId: string,
    id: string,
    kind: InitiativeEntry['kind'],
    creatures: readonly string[] = [],
  ): Promise<void> {
    const db = await firestore();
    const entryRef = doc(db, CAMPAIGNS, campaignId, INITIATIVE, id);
    if (kind !== 'enemy') {
      const batch = writeBatch(db);
      for (const each of [id, ...creatures]) {
        batch.delete(doc(db, CAMPAIGNS, campaignId, INITIATIVE, each));
      }
      return batch.commit();
    }
    const detailsRef = doc(db, CAMPAIGNS, campaignId, ENEMIES, id);
    await runTransaction(db, async (tx) => {
      const [details, entry] = [await tx.get(detailsRef), await tx.get(entryRef)];
      const defeated = entry.exists() && details.get('health') === 0;
      if (defeated) await this.postDefeat(tx, db, campaignId, entry);
      tx.delete(entryRef);
      tx.delete(detailsRef);
    });
  }

  /**
   * DM: changes one enemy's Health, state, conditions, magicka or fatigue (or its reveal) in a transaction:
   * reads the details and the entry as they are now, lets `compute` (a builder from
   * campaigns/enemy-actions.ts) work out the result from them, and writes both documents.
   * Firestore runs it again if either changed meanwhile, so two quick clicks or two DM tabs
   * never overwrite each other. A refusal throws EnemyRefusedError and writes nothing.
   */
  async changeEnemy(
    campaignId: string,
    id: string,
    compute: (now: EnemyNow) => EnemyUpdate | EnemyRefusal,
  ): Promise<EnemyUpdate> {
    const db = await firestore();
    const detailsRef = doc(db, CAMPAIGNS, campaignId, ENEMIES, id);
    const entryRef = doc(db, CAMPAIGNS, campaignId, INITIATIVE, id);
    return runTransaction(db, async (tx) => {
      const [details, entry] = [await tx.get(detailsRef), await tx.get(entryRef)];
      if (!details.exists() || !entry.exists() || entry.get('kind') !== 'enemy') {
        throw new EnemyRefusedError('That enemy is no longer in the order.');
      }
      const result = compute({
        details: details.data() as EnemyDetails,
        entry: entry.data() as EnemyInitiativeEntry,
      });
      if (result.kind === 'problem') throw new EnemyRefusedError(result.problem, !!result.changed);
      if (isDefeat(details.data() as EnemyDetails, result)) {
        await this.postDefeat(tx, db, campaignId, entry);
      }
      if (result.kind === 'remove') {
        tx.delete(entryRef);
        tx.delete(detailsRef);
        return result;
      }
      tx.update(detailsRef, { ...result.details, updatedAt: serverTimestamp() });
      tx.update(entryRef, { ...result.entry, updatedAt: serverTimestamp() });
      return result;
    });
  }

  /**
   * Posts an enemy's defeat, once: nothing when the Journal already has it (killed, healed and
   * killed again). It reads, so it comes before the transaction's writes.
   */
  private async postDefeat(
    tx: Transaction,
    db: Firestore,
    campaignId: string,
    entry: DocumentSnapshot<DocumentData>,
  ): Promise<void> {
    const id = defeatedEventId(entry.id);
    const posted = await tx.get(doc(db, CAMPAIGNS, campaignId, JOURNAL, id));
    if (posted.exists()) return;
    postEvent(
      tx,
      db,
      campaignId,
      defeatedEvent(entry.id, entry.data() as EnemyInitiativeEntry),
      id,
    );
  }

  /**
   * DM: puts a roll at the top of the encounter's recent rolls (the last DM_ROLLS_KEPT), in a
   * transaction so rolls from two tabs both stay. DM only (encounterDm), never seen by players.
   */
  async addRoll(campaignId: string, roll: DmRoll): Promise<void> {
    const db = await firestore();
    const ref = doc(db, CAMPAIGNS, campaignId, ENCOUNTER_DM, ENCOUNTER_ID);
    await runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      const rolls = [roll, ...((current.get('rolls') as DmRoll[] | undefined) ?? [])].slice(
        0,
        DM_ROLLS_KEPT,
      );
      tx.set(ref, { rolls, updatedAt: serverTimestamp() }, { merge: true });
    });
  }

  private applyChanges(
    db: Firestore,
    batch: ReturnType<typeof writeBatch>,
    campaignId: string,
    changes: EntryChange[],
  ): void {
    for (const c of changes) {
      if (c.entry && Object.keys(c.entry).length) {
        batch.update(doc(db, CAMPAIGNS, campaignId, INITIATIVE, c.id), {
          ...c.entry,
          updatedAt: serverTimestamp(),
        });
      }
      if (c.details && Object.keys(c.details).length) {
        batch.update(doc(db, CAMPAIGNS, campaignId, ENEMIES, c.id), {
          ...c.details,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }
}

/** A change the enemy's current state refuses (nothing was written). */
export class EnemyRefusedError extends Error {
  constructor(
    message: string,
    /** Its Health moved since the DM's screen showed it. */
    readonly changed = false,
  ) {
    super(message);
    this.name = 'EnemyRefusedError';
  }
}

/** Starts a listener once Firestore has loaded; returns the stop, even before it started. */
function listen(start: (db: Firestore) => () => void, onError: (error: unknown) => void) {
  let stop: (() => void) | null = null;
  let stopped = false;
  void firestore().then((db) => {
    if (!stopped) stop = start(db);
  }, onError);
  return () => {
    stopped = true;
    stop?.();
  };
}
