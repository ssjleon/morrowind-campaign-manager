/**
 * The Firestore calls for the DM's library of custom items: users/{uid}/customItems/{id}
 * (models/custom-item.model.ts). Logic-free: the form checks and cleans the item first
 * (rules/custom-items.ts). The rules tests (firestore-tests/offers.test.ts) write through it.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { CustomItem, SavedCustomItem, WithId } from '../models';

const BATCH_SIZE = 450;
const library = (db: Firestore, uid: string) => collection(db, 'users', uid, 'customItems');
const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

@Injectable({ providedIn: 'root' })
export class CustomItemBackend {
  watch(
    uid: string,
    next: (items: WithId<SavedCustomItem>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        library(db, uid),
        (s) =>
          next(
            s.docs.map((d) => {
              const data = d.data({ serverTimestamps: 'estimate' });
              return {
                id: d.id,
                item: data['item'] as CustomItem,
                createdAt: toDate(data['createdAt']),
                updatedAt: toDate(data['updatedAt']),
              };
            }),
          ),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  async create(uid: string, item: CustomItem): Promise<string> {
    const ref = doc(library(await firestore(), uid));
    await setDoc(ref, { item, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return ref.id;
  }

  async update(uid: string, id: string, item: CustomItem): Promise<void> {
    await updateDoc(doc(library(await firestore(), uid), id), {
      item,
      updatedAt: serverTimestamp(),
    });
  }

  async delete(uid: string, id: string): Promise<void> {
    await deleteDoc(doc(library(await firestore(), uid), id));
  }

  /** Deleting the account. */
  async deleteAll(uid: string): Promise<void> {
    const db = await firestore();
    const { docs } = await getDocs(library(db, uid));
    for (let start = 0; start < docs.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const d of docs.slice(start, start + BATCH_SIZE)) batch.delete(d.ref);
      await batch.commit();
    }
  }
}
