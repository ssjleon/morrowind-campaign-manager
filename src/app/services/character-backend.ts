/**
 * Thin wrapper around the Firestore calls for characters/{id}, like AuthBackend for auth:
 * tests replace it through DI with a fake, so keep decisions out of here.
 *
 * Firestore is imported statically here. That's fine because only lazy-loaded pages
 * (character creation, dashboard) use this service, so the Firestore code lands in their
 * chunks, never in the first download.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  DocumentSnapshot,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { CharacterDoc, DraftToSave, NewCharacter, WithId } from '../models';

const COLLECTION = 'characters';
const INVENTORY = 'inventory';
/** Firestore allows 500 writes per batch; stay below it. */
const BATCH_SIZE = 450;

/** Firestore Timestamps become Dates. Pending server timestamps are estimated locally. */
function toCharacter(snapshot: DocumentSnapshot<DocumentData>): WithId<CharacterDoc> {
  const data = snapshot.data({ serverTimestamps: 'estimate' })!;
  const date = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);
  return {
    ...data,
    id: snapshot.id,
    updatedAt: date(data['updatedAt']),
    ...(data['status'] === 'active' ? { createdAt: date(data['createdAt']) } : {}),
  } as WithId<CharacterDoc>;
}

@Injectable({ providedIn: 'root' })
export class CharacterBackend {
  /** A new, unused document id (no network). */
  async newId(): Promise<string> {
    return doc(collection(await firestore(), COLLECTION)).id;
  }

  /** Writes the whole draft (creating it the first time) and stamps updatedAt. */
  async saveDraft(id: string, draft: DraftToSave): Promise<void> {
    const db = await firestore();
    await setDoc(doc(db, COLLECTION, id), { ...draft, updatedAt: serverTimestamp() });
  }

  /** Replaces the draft with the finished character and stamps createdAt and updatedAt. */
  async saveNewCharacter(id: string, character: NewCharacter): Promise<void> {
    const db = await firestore();
    await setDoc(doc(db, COLLECTION, id), {
      ...character,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  /** The character, or null if there is none with that id. */
  async get(id: string): Promise<WithId<CharacterDoc> | null> {
    const snapshot = await getDoc(doc(await firestore(), COLLECTION, id));
    return snapshot.exists() ? toCharacter(snapshot) : null;
  }

  /**
   * Every character the user owns, drafts included. Not ordered: sorting here would need a
   * composite index (ownerId + updatedAt), and a player has only a few characters.
   */
  async listMine(uid: string): Promise<WithId<CharacterDoc>[]> {
    const db = await firestore();
    const snapshot = await getDocs(query(collection(db, COLLECTION), where('ownerId', '==', uid)));
    return snapshot.docs.map(toCharacter);
  }

  /**
   * Deletes the character and its inventory subcollection (Firestore never deletes
   * subcollections along with their parent document).
   *
   * The items go first, in batches (several deletes sent as one request), because the
   * inventory rules check the owner on the parent document. If this stops halfway, calling
   * it again finishes the job.
   */
  async deleteWithInventory(id: string): Promise<void> {
    const db = await firestore();
    const items = await getDocs(collection(db, COLLECTION, id, INVENTORY));
    for (let start = 0; start < items.docs.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const item of items.docs.slice(start, start + BATCH_SIZE)) batch.delete(item.ref);
      await batch.commit();
    }
    await deleteDoc(doc(db, COLLECTION, id));
  }
}
