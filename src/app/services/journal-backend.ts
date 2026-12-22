/**
 * The Firestore calls for the party Journal (models/journal.model.ts):
 * campaigns/{id}/journal/{entryId}. Logic-free; the rules tests (firestore-tests/journal.test.ts)
 * write through it. Most events are written by the other backends in the same batch as what
 * happened (`postEvent`); only reaching a level is its own write, after the level is saved.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { levelEventId } from '../campaigns/journal';
import { firestore } from '../core/firebase';
import {
  JournalEntry,
  JournalFilter,
  JournalText,
  NewJournalEvent,
  WithId,
  WrittenEntry,
} from '../models';

export const JOURNAL = 'journal';
const BATCH_SIZE = 450;

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toEntry(snapshot: DocumentSnapshot<DocumentData>): WithId<JournalEntry> {
  const data = snapshot.data({ serverTimestamps: 'estimate' })!;
  return {
    ...(data as JournalEntry),
    id: snapshot.id,
    createdAt: toDate(data['createdAt']),
    ...(data['type'] === 'written' ? { updatedAt: toDate(data['updatedAt']) } : {}),
  } as WithId<JournalEntry>;
}

const eventDoc = (e: NewJournalEvent): DocumentData => ({
  type: 'event',
  secret: false,
  event: e.event,
  characterId: e.characterId,
  characterName: e.characterName,
  data: e.data,
  createdAt: serverTimestamp(),
});

/** Adds an event to a batch or transaction, so it is posted exactly when the rest is saved. */
export function postEvent(
  write: { set(ref: DocumentReference, data: DocumentData): unknown },
  db: Firestore,
  campaignId: string,
  event: NewJournalEvent,
  id?: string,
): void {
  const all = collection(db, 'campaigns', campaignId, JOURNAL);
  write.set(id ? doc(all, id) : doc(all), eventDoc(event));
}

/** What to read: players never ask for hidden entries, or the rules refuse the whole query. */
export interface JournalQuery {
  isDm: boolean;
  filter: JournalFilter;
  max: number;
}

@Injectable({ providedIn: 'root' })
export class JournalBackend {
  /**
   * Live: the newest `max` entries. Each combination of conditions needs its composite index
   * in firestore.indexes.json (the emulator doesn't check that).
   */
  watch(
    campaignId: string,
    { isDm, filter, max }: JournalQuery,
    next: (entries: WithId<JournalEntry>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        query(
          collection(db, 'campaigns', campaignId, JOURNAL),
          ...(isDm ? [] : [where('secret', '==', false)]),
          ...(filter === 'all' ? [] : [where('type', '==', filter)]),
          orderBy('createdAt', 'desc'),
          limit(max),
        ),
        (s) => next(s.docs.map(toEntry)),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  async create(
    campaignId: string,
    author: Pick<WrittenEntry, 'authorId' | 'authorName' | 'characterId'>,
    entry: JournalText,
  ): Promise<void> {
    const db = await firestore();
    await setDoc(doc(collection(db, 'campaigns', campaignId, JOURNAL)), {
      type: 'written',
      secret: entry.secret,
      authorId: author.authorId,
      authorName: author.authorName,
      characterId: author.characterId,
      title: entry.title,
      text: entry.text,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  async edit(campaignId: string, id: string, entry: JournalText): Promise<void> {
    await updateDoc(doc(await firestore(), 'campaigns', campaignId, JOURNAL, id), {
      title: entry.title,
      text: entry.text,
      secret: entry.secret,
      updatedAt: serverTimestamp(),
    });
  }

  /** The DM shows an "Only me" entry to the party; its date stays. */
  async reveal(campaignId: string, id: string): Promise<void> {
    await updateDoc(doc(await firestore(), 'campaigns', campaignId, JOURNAL, id), {
      secret: false,
    });
  }

  async remove(campaignId: string, id: string): Promise<void> {
    await deleteDoc(doc(await firestore(), 'campaigns', campaignId, JOURNAL, id));
  }

  /**
   * "Manami reached level 5", after the level was saved. Refused when it was already posted
   * (levelling down and up again), so callers ignore a failure.
   */
  async levelReached(
    campaignId: string,
    character: { id: string; name: string },
    level: number,
  ): Promise<void> {
    const id = levelEventId(character.id, level);
    await setDoc(
      doc(await firestore(), 'campaigns', campaignId, JOURNAL, id),
      eventDoc({
        event: 'level',
        characterId: character.id,
        characterName: character.name,
        data: { level },
      }),
    );
  }

  /** The DM, deleting the campaign: every entry, a batch at a time. */
  async deleteAll(campaignId: string): Promise<void> {
    const db = await firestore();
    const some = query(collection(db, 'campaigns', campaignId, JOURNAL), limit(BATCH_SIZE));
    for (;;) {
      const { docs } = await getDocs(some);
      if (!docs.length) return;
      const batch = writeBatch(db);
      for (const d of docs) batch.delete(d.ref);
      await batch.commit();
    }
  }
}
