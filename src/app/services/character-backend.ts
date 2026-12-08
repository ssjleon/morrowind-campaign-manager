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
  deleteField,
  onSnapshot,
  updateDoc,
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
import {
  Character,
  CharacterDoc,
  DraftToSave,
  InventoryItem,
  NewCharacter,
  normalizeCharacter,
  WithId,
} from '../models';

const COLLECTION = 'characters';
const INVENTORY = 'inventory';
const LOG = 'log';
/** Firestore allows 500 writes per batch; stay below it. */
const BATCH_SIZE = 450;

/** Firestore Timestamps become Dates. Pending server timestamps are estimated locally. */
function toCharacter(snapshot: DocumentSnapshot<DocumentData>): WithId<CharacterDoc> {
  // Older active documents are brought up to the current shape (normalizeCharacter).
  const data = normalizeCharacter(snapshot.data({ serverTimestamps: 'estimate' })!);
  const date = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);
  return {
    ...data,
    id: snapshot.id,
    updatedAt: date(data['updatedAt']),
    ...(data['status'] !== 'draft' ? { createdAt: date(data['createdAt']) } : {}),
  } as WithId<CharacterDoc>;
}

/**
 * What the character sheet saves while playing: the current resources, gold, known
 * spells and the play state. Everything else on an active character is set at creation
 * (and, later, by levelling up).
 */
export type PlayStateToSave = Pick<
  Character,
  'resources' | 'gold' | 'knownSpells' | 'attributeDamage' | 'effects' | 'powerUses' | 'notes'
>;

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
   * Saves the sheet's play state on an active character. The whole set is always sent, so
   * an older document gets every field at once (the rules check the complete document),
   * and its old `knownSpellIds` field is removed.
   */
  async savePlayState(id: string, state: PlayStateToSave): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(db, COLLECTION, id), {
      ...state,
      knownSpellIds: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  /**
   * Calls `next` with the character's inventory now and after every change (a live
   * listener: the DM will add items while the sheet is open). Returns the function that
   * stops listening.
   */
  watchInventory(
    characterId: string,
    next: (items: WithId<InventoryItem>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        collection(db, COLLECTION, characterId, INVENTORY),
        (snapshot) =>
          next(snapshot.docs.map((d) => ({ ...(d.data() as InventoryItem), id: d.id }))),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /** Equips or unequips an inventory item. */
  async setEquipped(characterId: string, itemId: string, equipped: boolean): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(db, COLLECTION, characterId, INVENTORY, itemId), { equipped });
  }

  /** Drops some of a stack (`remaining` left), or the whole item when `remaining` is 0. */
  async dropItem(characterId: string, itemId: string, remaining: number): Promise<void> {
    const db = await firestore();
    const ref = doc(db, COLLECTION, characterId, INVENTORY, itemId);
    if (remaining > 0) await updateDoc(ref, { quantity: remaining });
    else await deleteDoc(ref);
  }

  /**
   * Deletes a character with its subcollections (Firestore never deletes subcollections
   * along with their parent document).
   *
   * An active character is first marked 'deleting': its combat log is append-only, and
   * the rules let log entries be deleted only in that state. Then the inventory and the
   * log go, in batches (several deletes sent as one request), and the character last,
   * because the subcollection rules read the owner from it. If this stops halfway,
   * calling it again finishes the job. A draft has no log, so it is deleted straight away.
   */
  async deleteCharacter(character: Pick<WithId<CharacterDoc>, 'id' | 'status'>): Promise<void> {
    const db = await firestore();
    const { id } = character;
    if (character.status === 'active') {
      await updateDoc(doc(db, COLLECTION, id), {
        status: 'deleting',
        updatedAt: serverTimestamp(),
      });
    }
    for (const sub of [INVENTORY, LOG]) {
      if (sub === LOG && character.status === 'draft') continue;
      const docs = await getDocs(collection(db, COLLECTION, id, sub));
      for (let start = 0; start < docs.docs.length; start += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const item of docs.docs.slice(start, start + BATCH_SIZE)) batch.delete(item.ref);
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, COLLECTION, id));
  }
}
