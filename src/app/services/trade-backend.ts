/**
 * The Firestore calls for trades between players (models/trade.model.ts):
 * campaigns/{id}/trades/{uidA_uidB}. What is written comes from campaigns/trades.ts; the rules
 * tests (firestore-tests/trades.test.ts) write through it.
 *
 * Every step is a transaction that reads the trade first and checks its key and status, so a
 * double click, a second tab or a replaced offer changes nothing. The last step writes both
 * inventories at once. The player who takes it can't read the other inventory: the rules
 * compare each item with the offered copy and refuse everything when one has changed.
 *
 * Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  doc,
  DocumentData,
  DocumentReference,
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
  where,
  WriteBatch,
  writeBatch,
} from 'firebase/firestore';
import {
  canSplit,
  completedLine,
  isOpen,
  NOTHING,
  needsAnswerFrom,
  otherParty,
  pairId,
  picksProblem,
  receivedDoc,
  receivedId,
  sideOf,
  splitDocs,
  stepLine,
  stillOffered,
  tradeCopy,
  tradeEvent,
  tradeId,
  TradePick,
  TradeSide,
} from '../campaigns/trades';
import { firestore } from '../core/firebase';
import { firestoreErrorCode } from '../core/firestore-errors';
import {
  InventoryItem,
  journalWrite,
  LogLine,
  Trade,
  TradeItem,
  TradeParty,
  TradeStatus,
  WithId,
} from '../models';
import { postEvent } from './journal-backend';

export const TRADES = 'trades';
const BATCH_SIZE = 450;

/** 'closed': already answered, cancelled or replaced by another trade; nothing was changed. */
export type TradeResult = 'done' | 'closed';

/** The player acting, with their character. */
export type TradeActor = TradeParty & { name: string };

/** A step that can't be taken, with the reason to show; nothing was written. */
export class TradeRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TradeRefusedError';
  }
}

export const OWN_ITEM_CHANGED =
  'One of your items was sold, used, equipped or changed since you offered it. Nothing was traded: cancel the trade and offer it again.';
export const ITEM_CHANGED =
  'An item in this trade was sold, used, equipped or changed since it was offered. Nothing was traded: decline or cancel, and offer again.';
export const ALREADY_OPEN = 'You already have an open trade with this player';
const NOT_YOURS_ANY_MORE = 'One of these items is no longer in your inventory, or was changed';

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toTrade(snapshot: DocumentSnapshot<DocumentData>): WithId<Trade> {
  const data = snapshot.data({ serverTimestamps: 'estimate' })!;
  return {
    ...(data as Trade),
    id: snapshot.id,
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

const tradesOf = (db: Firestore, campaignId: string) =>
  collection(db, 'campaigns', campaignId, TRADES);
const itemRef = (db: Firestore, characterId: string, itemId: string) =>
  doc(db, 'characters', characterId, 'inventory', itemId);

/** Firestore's own 20-character ids: letters and digits only. */
const randomId = (db: Firestore) => doc(collection(db, 'characters')).id;

/**
 * A player leaves the campaign (or the DM, `by`, takes them out): their open trades are
 * cancelled in the same batch. Nothing had moved, so there is nothing to give back.
 */
export async function cancelTrades(
  db: Firestore,
  batch: WriteBatch,
  campaignId: string,
  playerId: string,
  by: string,
): Promise<void> {
  const mine = await getDocs(
    query(tradesOf(db, campaignId), where('players', 'array-contains', playerId)),
  );
  for (const d of mine.docs) {
    if (isOpen(d.data() as Trade)) batch.update(d.ref, closing('cancelled', by));
  }
}

const closing = (status: TradeStatus, by: string) => ({
  status,
  closedBy: by,
  updatedAt: serverTimestamp(),
});

@Injectable({ providedIn: 'root' })
export class TradeBackend {
  /** The player's trades in the campaign, open and closed (one per partner), live. */
  watchMine(
    campaignId: string,
    uid: string,
    next: (trades: WithId<Trade>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        query(tradesOf(db, campaignId), where('players', 'array-contains', uid)),
        // Only what the server confirmed: a trade that is refused never looks completed.
        { includeMetadataChanges: true },
        (s) => {
          if (!s.metadata.hasPendingWrites) next(s.docs.map(toTrade));
        },
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /** Offers items to another member. Stacks offered in part are split in the same write. */
  async offer(
    campaignId: string,
    me: TradeActor,
    to: Omit<TradeParty, 'name'> & { label: string },
    picks: readonly TradePick[],
    text: string,
  ): Promise<void> {
    const problem = picksProblem(picks);
    if (problem) throw new TradeRefusedError(problem);
    const db = await firestore();
    const ref = doc(tradesOf(db, campaignId), pairId(me.uid, to.uid));
    await runTransaction(db, async (tx) => {
      const now = await tx.get(ref);
      if (now.exists() && isOpen(now.data() as Trade)) throw new TradeRefusedError(ALREADY_OPEN);
      const gives = await this.takeOut(tx, db, me.characterId, picks);
      tx.set(ref, {
        key: randomId(db),
        players: [me.uid, to.uid].sort(),
        from: { uid: me.uid, characterId: me.characterId, name: me.name },
        to: { uid: to.uid, characterId: to.characterId, name: null },
        gives,
        returns: [],
        givesText: text,
        returnsText: NOTHING,
        status: 'offered',
        closedBy: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      this.log(tx, db, me, stepLine('offered', me.name, to.label, `Offered: ${text}`));
    }).catch(async (error: unknown) => {
      if (firestoreErrorCode(error) !== 'permission-denied') throw error;
      // Both offered at the same moment: the other player's trade was first.
      const now = await getDocFromServer(ref).catch(() => null);
      if (now?.exists() && isOpen(now.data() as Trade)) throw new TradeRefusedError(ALREADY_OPEN);
      throw error;
    });
  }

  /** The other player adds items in return; the first one then confirms or declines. */
  async counter(
    campaignId: string,
    trade: Pick<WithId<Trade>, 'id' | 'key'>,
    me: TradeActor,
    picks: readonly TradePick[],
    text: string,
  ): Promise<TradeResult> {
    const problem = picksProblem(picks);
    if (problem) throw new TradeRefusedError(problem);
    return this.step(campaignId, trade, async (tx, db, ref, now) => {
      if (now.status !== 'offered' || now.to.uid !== me.uid) return 'closed';
      const returns = await this.takeOut(tx, db, me.characterId, picks);
      tx.update(ref, {
        returns,
        returnsText: text,
        to: { ...now.to, name: me.name },
        status: 'countered',
        updatedAt: serverTimestamp(),
      });
      this.log(
        tx,
        db,
        me,
        stepLine('countered', me.name, now.from.name ?? 'another player', `Added: ${text}`),
      );
      return 'done';
    });
  }

  /** Declining (the one who answers) or cancelling (either player): nothing moves. */
  close(
    campaignId: string,
    trade: Pick<WithId<Trade>, 'id' | 'key'>,
    me: TradeActor,
    status: 'declined' | 'cancelled',
    otherLabel: string,
  ): Promise<TradeResult> {
    return this.step(campaignId, trade, async (tx, db, ref, now) => {
      if (!isOpen(now)) return 'closed';
      tx.update(ref, closing(status, me.uid));
      this.log(tx, db, me, stepLine(status, me.name, otherLabel));
      return 'done';
    });
  }

  /**
   * The last answer: everything moves in this one transaction, or nothing does. Taken again
   * after the server's answer was lost, it finds the trade completed and says 'done'.
   */
  complete(
    campaignId: string,
    trade: Pick<WithId<Trade>, 'id' | 'key'>,
    me: TradeActor,
  ): Promise<TradeResult> {
    const landed = (t: Trade) => t.status === 'completed' && t.closedBy === me.uid;
    const write = async (
      tx: Transaction,
      db: Firestore,
      ref: DocumentReference,
      before: WithId<Trade>,
    ): Promise<TradeResult> => {
      if (landed(before)) return 'done';
      if (!needsAnswerFrom(before, me.uid)) return 'closed';
      const now: WithId<Trade> =
        sideOf(before, me.uid) === 'to'
          ? { ...before, to: { ...before.to, name: me.name } }
          : before;
      const mine = sideOf(now, me.uid) === 'from' ? now.gives : now.returns;
      const own = await Promise.all(mine.map((i) => tx.get(itemRef(db, me.characterId, i.itemId))));
      if (own.some((s, i) => !stillOffered(mine[i], s.data())))
        throw new TradeRefusedError(OWN_ITEM_CHANGED);

      const move = (items: readonly TradeItem[], side: TradeSide, giver: TradeParty) =>
        items.forEach((item, slot) => {
          const id = receivedId(now.id, now.key, side, slot);
          tx.set(itemRef(db, otherParty(now, giver.uid).characterId, id), {
            ...receivedDoc(item),
            addedAt: serverTimestamp(),
          });
          tx.set(itemRef(db, giver.characterId, item.itemId), {
            tradedTo: id,
            tradedAt: serverTimestamp(),
          });
        });
      move(now.gives, 'from', now.from);
      move(now.returns, 'to', now.to);
      tx.update(ref, { ...closing('completed', me.uid), to: now.to });
      const id = tradeId(now.id, now.key);
      this.log(tx, db, now.from, completedLine(now, 'from'), id);
      this.log(tx, db, now.to, completedLine(now, 'to'), id);
      postEvent(tx, db, campaignId, tradeEvent(now), id);
      return 'done';
    };
    return this.step(campaignId, trade, write, landed);
  }

  /** Every trade of a campaign that is being deleted. */
  async deleteAll(campaignId: string): Promise<void> {
    const db = await firestore();
    const { docs } = await getDocs(tradesOf(db, campaignId));
    for (let start = 0; start < docs.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const d of docs.slice(start, start + BATCH_SIZE)) batch.delete(d.ref);
      await batch.commit();
    }
  }

  private async step(
    campaignId: string,
    { id, key }: Pick<WithId<Trade>, 'id' | 'key'>,
    write: (
      tx: Transaction,
      db: Firestore,
      ref: DocumentReference,
      now: WithId<Trade>,
    ) => Promise<TradeResult>,
    landed?: (now: Trade) => boolean,
  ): Promise<TradeResult> {
    const db = await firestore();
    const ref = doc(tradesOf(db, campaignId), id);
    let seen: unknown = null;
    return runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists() || snapshot.data()['key'] !== key) return 'closed' as const;
      seen = snapshot.data()['status'];
      return write(tx, db, ref, toTrade(snapshot));
    }).catch(async (error: unknown) => {
      if (firestoreErrorCode(error) !== 'permission-denied') throw error;
      // Refused: another tab or the other player was faster, or an item has changed.
      const now = await getDocFromServer(ref).catch(() => null);
      if (!now) throw error;
      // This step did land, in another tab or before the connection dropped.
      if (now.get('key') === key && landed?.(now.data() as Trade)) return 'done' as const;
      if (!now.exists() || now.data()['key'] !== key || now.data()['status'] !== seen)
        return 'closed' as const;
      throw new TradeRefusedError(ITEM_CHANGED);
    });
  }

  /**
   * The picked documents as the trade holds them. Part of a stack: the stack is replaced by two
   * new documents, so a stale write to the old one (another tab, or a phone that was offline)
   * fails instead of bringing pieces back.
   */
  private async takeOut(
    tx: Transaction,
    db: Firestore,
    characterId: string,
    picks: readonly TradePick[],
  ): Promise<TradeItem[]> {
    const docs = await Promise.all(picks.map((p) => tx.get(itemRef(db, characterId, p.itemId))));
    return docs.map((s, i) => {
      const data = s.data();
      const { itemId, quantity } = picks[i];
      const owned = data?.['quantity'] as number | undefined;
      if (!data || !owned || data['equipped'] !== false || data['fades'] || quantity > owned)
        throw new TradeRefusedError(NOT_YOURS_ANY_MORE);
      if (quantity === owned) return { itemId, item: tradeCopy(data) };
      if (!canSplit(data as InventoryItem))
        throw new TradeRefusedError('A stack that is partly used or enchanted is traded whole');
      const [offered, rest] = splitDocs(data, itemId, quantity);
      // One new random id for both halves: the rules find the other half by it.
      const stem = randomId(db);
      tx.set(itemRef(db, characterId, `${stem}-1`), { ...offered, addedAt: serverTimestamp() });
      tx.set(itemRef(db, characterId, `${stem}-2`), { ...rest, addedAt: serverTimestamp() });
      tx.delete(s.ref);
      return { itemId: `${stem}-1`, item: tradeCopy(offered) };
    });
  }

  private log(tx: Transaction, db: Firestore, who: TradeParty, line: LogLine, id?: string): void {
    const { path, entry } = journalWrite(
      { id: who.characterId, campaignId: null, name: who.name ?? '' },
      line,
      who.uid,
    );
    const all = collection(db, ...path);
    tx.set(id ? doc(all, id) : doc(all), {
      ...entry,
      // The rules compare the last step's text with the trade, so it isn't clipped.
      ...(id ? { detail: line.detail } : {}),
      createdAt: serverTimestamp(),
    });
  }
}
