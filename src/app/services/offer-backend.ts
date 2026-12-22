/**
 * The Firestore calls for items the DM offers (models/offer.model.ts):
 * campaigns/{id}/offers/{offerId}. What is written comes from campaigns/offers.ts; the rules
 * tests (firestore-tests/offers.test.ts) write through it.
 *
 * Accepting, declining and noting are transactions: each reads the offer first and does
 * nothing when it was already answered, so a double click or a second tab can't add an item
 * (or log it) twice. A transaction needs a connection; offline it fails and says so.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  doc,
  DocumentData,
  DocumentSnapshot,
  Firestore,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  Transaction,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { acceptedItem, needsNote, offerLine } from '../campaigns/offers';
import { itemEvent, itemEventId } from '../campaigns/journal';
import { firestore } from '../core/firebase';
import { journalWrite, NewOffer, Offer, OfferStatus, WithId } from '../models';
import { postEvent } from './journal-backend';

export const OFFERS = 'offers';
const BATCH_SIZE = 450;

export type AnswerResult = 'done' | 'alreadyAnswered';

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toOffer(snapshot: DocumentSnapshot<DocumentData>): WithId<Offer> {
  const data = snapshot.data({ serverTimestamps: 'estimate' })!;
  return {
    ...(data as Offer),
    id: snapshot.id,
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

@Injectable({ providedIn: 'root' })
export class OfferBackend {
  /** The DM's list: every offer of the campaign, live. */
  watchAll(
    campaignId: string,
    next: (offers: WithId<Offer>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return this.listen((db) => query(collection(db, 'campaigns', campaignId, OFFERS)), next, error);
  }

  /** The player's own offers that are pending, or withdrawn (to be told once), live. */
  watchMine(
    campaignId: string,
    playerId: string,
    next: (offers: WithId<Offer>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return this.listen(
      (db) =>
        query(
          collection(db, 'campaigns', campaignId, OFFERS),
          where('ownerId', '==', playerId),
          where('status', 'in', ['pending', 'withdrawn'] satisfies OfferStatus[]),
        ),
      next,
      error,
    );
  }

  /** The DM offers something: all of these or none. */
  async create(campaignId: string, offers: readonly NewOffer[]): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    for (const offer of offers) {
      batch.set(doc(collection(db, 'campaigns', campaignId, OFFERS)), {
        characterId: offer.characterId,
        ownerId: offer.ownerId,
        characterName: offer.characterName,
        item: offer.item,
        quantity: offer.quantity,
        message: offer.message,
        quiet: offer.quiet ?? false,
        status: 'pending',
        noted: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  /** The DM takes a pending offer back; refused by the rules once it was answered. */
  async withdraw(campaignId: string, offerId: string): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(db, 'campaigns', campaignId, OFFERS, offerId), {
      status: 'withdrawn' satisfies OfferStatus,
      updatedAt: serverTimestamp(),
    });
  }

  /** The DM clears answered offers from the list. */
  async clear(campaignId: string, offerIds: readonly string[]): Promise<void> {
    const db = await firestore();
    for (let start = 0; start < offerIds.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const id of offerIds.slice(start, start + BATCH_SIZE))
        batch.delete(doc(db, 'campaigns', campaignId, OFFERS, id));
      await batch.commit();
    }
  }

  /** Every offer of a campaign that is being deleted. */
  async deleteAll(campaignId: string): Promise<void> {
    const db = await firestore();
    const all = await getDocs(collection(db, 'campaigns', campaignId, OFFERS));
    await this.clear(
      campaignId,
      all.docs.map((d) => d.id),
    );
  }

  /**
   * The player accepts: the offer closes, the item goes in the inventory (under the offer's
   * id), the character's Journal gets its line and, unless the offer is quiet, the party
   * Journal its event, all at once.
   */
  accept(campaignId: string, offerId: string): Promise<AnswerResult> {
    return this.answer(campaignId, offerId, (tx, db, offer) => {
      tx.set(doc(db, 'characters', offer.characterId, 'inventory', offerId), {
        ...acceptedItem(offer),
        addedAt: serverTimestamp(),
      });
      const event = itemEvent(offerId, offer);
      if (event) postEvent(tx, db, campaignId, event, itemEventId(offerId));
      return 'accepted';
    });
  }

  decline(campaignId: string, offerId: string): Promise<AnswerResult> {
    return this.answer(campaignId, offerId, () => 'declined');
  }

  /** Writes a new or withdrawn offer to the character's Journal, once. */
  async note(campaignId: string, offerId: string): Promise<void> {
    const db = await firestore();
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'campaigns', campaignId, OFFERS, offerId);
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) return;
      const offer = toOffer(snapshot);
      if (!needsNote(offer)) return;
      tx.update(ref, { noted: offer.status, updatedAt: serverTimestamp() });
      this.log(tx, db, offer, offer.status);
    });
  }

  private async answer(
    campaignId: string,
    offerId: string,
    write: (tx: Transaction, db: Firestore, offer: WithId<Offer>) => 'accepted' | 'declined',
  ): Promise<AnswerResult> {
    const db = await firestore();
    const ref = doc(db, 'campaigns', campaignId, OFFERS, offerId);
    return runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) return 'alreadyAnswered';
      const offer = toOffer(snapshot);
      if (offer.status !== 'pending') return 'alreadyAnswered';
      const status = write(tx, db, offer);
      tx.update(ref, { status, noted: status, updatedAt: serverTimestamp() });
      this.log(tx, db, offer, status);
      return 'done' as const;
    }).catch(async (error: unknown) => {
      // Another tab answered in between: the rules refuse this one, which isn't a problem.
      const now = await getDocFromServer(ref).catch(() => null);
      if (now?.exists() && now.data()['status'] !== 'pending') return 'alreadyAnswered' as const;
      throw error;
    });
  }

  private log(tx: Transaction, db: Firestore, offer: Offer, status: OfferStatus): void {
    const line = offerLine(offer, status);
    if (!line) return;
    const { path, entry } = journalWrite(
      { id: offer.characterId, campaignId: null, name: offer.characterName },
      line,
      offer.ownerId,
    );
    tx.set(doc(collection(db, ...path)), { ...entry, createdAt: serverTimestamp() });
  }

  private listen(
    source: (db: Firestore) => ReturnType<typeof query>,
    next: (offers: WithId<Offer>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        source(db),
        (s) => next(s.docs.map((d) => toOffer(d as DocumentSnapshot<DocumentData>))),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }
}
