/**
 * The Firestore calls for prepared encounters (models/prepared-encounter.model.ts):
 * campaigns/{id}/prepared/{eid} (a campaign's list) and users/{uid}/encounters/{eid} (the
 * DM's library). Logic-free like InitiativeBackend: checks, copies and loading are in
 * campaigns/prepared-encounters.ts and the pages. The rules tests
 * (firestore-tests/prepared.test.ts) write through it.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  CollectionReference,
  deleteDoc,
  doc,
  DocumentData,
  Firestore,
  getDocs,
  onSnapshot,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { PreparedEncounter, PreparedEncounterData, PreparedEnemy, WithId } from '../models';

/** Where a prepared encounter lives: a campaign's list, or a user's library. */
export type PreparedPlace = { campaignId: string } | { uid: string };

export const PREPARED = 'prepared';
export const LIBRARY = 'encounters';
const BATCH_SIZE = 450;

function placeCollection(db: Firestore, place: PreparedPlace): CollectionReference {
  return 'campaignId' in place
    ? collection(db, 'campaigns', place.campaignId, PREPARED)
    : collection(db, 'users', place.uid, LIBRARY);
}

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toPrepared(snapshot: QueryDocumentSnapshot<DocumentData>): WithId<PreparedEncounter> {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return {
    id: snapshot.id,
    name: data['name'],
    notes: data['notes'] ?? '',
    // Older enemies have no colour: null (neutral) until the encounter is saved again.
    enemies: ((data['enemies'] ?? []) as PreparedEnemy[]).map((e) => ({
      ...e,
      color: e.color ?? null,
    })),
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

/** Exactly the saved fields (no stray keys from the caller). */
function fields(data: PreparedEncounterData) {
  return {
    name: data.name,
    notes: data.notes,
    enemies: data.enemies.map((e) => ({
      sourceKey: e.sourceKey,
      baseName: e.baseName,
      color: e.color ?? null,
      name: e.name,
      shown: e.shown,
    })),
  };
}

@Injectable({ providedIn: 'root' })
export class PreparedBackend {
  /** Live: the prepared encounters of a place, newest first is up to the page. */
  watch(
    place: PreparedPlace,
    next: (list: WithId<PreparedEncounter>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (!stopped) {
        stop = onSnapshot(placeCollection(db, place), (s) => next(s.docs.map(toPrepared)), error);
      }
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /** Once (the "From library…" dialog). */
  async list(place: PreparedPlace): Promise<WithId<PreparedEncounter>[]> {
    const db = await firestore();
    return (await getDocs(placeCollection(db, place))).docs.map(toPrepared);
  }

  /** Creates a prepared encounter (new, a copy or a duplicate); returns its id. */
  async create(place: PreparedPlace, data: PreparedEncounterData): Promise<string> {
    const db = await firestore();
    const ref = doc(placeCollection(db, place));
    await setDoc(ref, {
      ...fields(data),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  }

  async update(place: PreparedPlace, id: string, data: PreparedEncounterData): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(placeCollection(db, place), id), {
      ...fields(data),
      updatedAt: serverTimestamp(),
    });
  }

  async delete(place: PreparedPlace, id: string): Promise<void> {
    const db = await firestore();
    await deleteDoc(doc(placeCollection(db, place), id));
  }

  /** Deletes every prepared encounter of a place (deleting a campaign or an account). */
  async deleteAll(place: PreparedPlace): Promise<void> {
    const db = await firestore();
    const snapshot = await getDocs(placeCollection(db, place));
    for (let start = 0; start < snapshot.docs.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const d of snapshot.docs.slice(start, start + BATCH_SIZE)) batch.delete(d.ref);
      await batch.commit();
    }
  }
}
