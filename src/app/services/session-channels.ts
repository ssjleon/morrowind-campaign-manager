/**
 * Where a character sheet sends its log entries and initiative rolls.
 *
 * - Not in a campaign (now): the solo log characters/{id}/log, and no initiative tracker.
 * - In a campaign (when campaigns exist): campaigns/{campaignId}/log, shared by every
 *   player, and the encounter's tracker campaigns/{campaignId}/initiative.
 *
 * The sheet only talks to the CombatLog and InitiativeTracker interfaces, so switching
 * a character to the campaign path needs no change in the sheet. The campaign classes are
 * written but can't be reached yet: the rules keep campaignId null until joining
 * campaigns is built (and the campaign rules are a TODO in CLAUDE.md).
 *
 * Firestore is imported statically: only the lazy-loaded character sheet uses this file.
 */
import { Injectable, Signal, signal } from '@angular/core';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  DocumentData,
  Firestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { InitiativeEntry, LogEntry, NewLogEntry, WithId } from '../models';

/** The newest entries shown; older ones stay stored. */
export const LOG_LIMIT = 200;

export type ChannelState = 'loading' | 'ready' | 'error';

export interface CombatLog {
  /** Newest first, live. */
  readonly entries: Signal<WithId<LogEntry>[]>;
  readonly state: Signal<ChannelState>;
  /** Adds an entry. Entries can never be changed or deleted afterwards. */
  append(entry: NewLogEntry): Promise<void>;
  /** Stops listening (when the sheet closes). */
  close(): void;
}

export interface InitiativeTracker {
  /** False outside a campaign: the drawer says "Join a campaign to use initiative". */
  readonly available: boolean;
  /** Highest first, live. Empty when unavailable. */
  readonly entries: Signal<WithId<InitiativeEntry>[]>;
  /** Whether the DM has started an encounter: only then does a roll add the character. */
  readonly encounterActive: Signal<boolean>;
  /** The entry whose turn it is, if any. */
  readonly currentEntryId: Signal<string | null>;
  /**
   * Adds the character with the result of an in-app roll (or updates their own entry).
   * Players can't type a number: the value always comes from the roll.
   */
  addSelf(entry: {
    characterId: string;
    ownerId: string;
    name: string;
    value: number;
  }): Promise<void>;
  /** Removes the character from the tracker. */
  leave(characterId: string): Promise<void>;
  close(): void;
}

export interface SessionChannels {
  log: CombatLog;
  initiative: InitiativeTracker;
}

/** The character fields that decide where its entries go. */
export interface ChannelOwner {
  id: string;
  campaignId: string | null;
}

/** Where a character's log lives: its campaign's log, or its own solo log. */
export function logCollectionPath(character: ChannelOwner): [string, ...string[]] {
  return character.campaignId
    ? ['campaigns', character.campaignId, 'log']
    : ['characters', character.id, 'log'];
}

/** Opens the channels for a character; tests replace it through DI. */
@Injectable({ providedIn: 'root' })
export class SessionChannelsFactory {
  open(character: ChannelOwner): SessionChannels {
    if (character.campaignId) {
      return {
        log: new FirestoreCombatLog(logCollectionPath(character)),
        initiative: new CampaignInitiative(character.campaignId),
      };
    }
    return {
      log: new FirestoreCombatLog(logCollectionPath(character)),
      initiative: new NoInitiative(),
    };
  }
}

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

/**
 * Starts a listener once Firestore has loaded; returns the function that stops it, even
 * if it hasn't started yet.
 */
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

/** A log in a Firestore collection (solo or campaign; same documents). */
export class FirestoreCombatLog implements CombatLog {
  private readonly list = signal<WithId<LogEntry>[]>([]);
  private readonly status = signal<ChannelState>('loading');
  readonly entries = this.list.asReadonly();
  readonly state = this.status.asReadonly();
  private readonly stop: () => void;

  constructor(private readonly path: [string, ...string[]]) {
    const fail = () => this.status.set('error');
    this.stop = listen(
      (db) =>
        onSnapshot(
          query(collection(db, ...path), orderBy('createdAt', 'desc'), limit(LOG_LIMIT)),
          (snapshot) => {
            const entries = snapshot.docs.map(toLogEntry);
            // Entries written here a moment ago carry an estimated time; keep newest first.
            entries.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
            this.list.set(entries);
            this.status.set('ready');
          },
          fail,
        ),
      fail,
    );
  }

  async append(entry: NewLogEntry): Promise<void> {
    const db = await firestore();
    const [first, ...rest] = this.path;
    await addDoc(collection(db, first, ...rest), { ...entry, createdAt: serverTimestamp() });
  }

  close(): void {
    this.stop();
  }
}

function toLogEntry(snapshot: QueryDocumentSnapshot<DocumentData>): WithId<LogEntry> {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return { ...(data as LogEntry), id: snapshot.id, createdAt: toDate(data['createdAt']) };
}

/** Outside a campaign there is no tracker. */
export class NoInitiative implements InitiativeTracker {
  readonly available = false;
  readonly entries = signal<WithId<InitiativeEntry>[]>([]).asReadonly();
  readonly encounterActive = signal(false).asReadonly();
  readonly currentEntryId = signal<string | null>(null).asReadonly();
  async addSelf(): Promise<void> {}
  async leave(): Promise<void> {}
  close(): void {}
}

/**
 * The encounter tracker of a campaign: campaigns/{id}/initiative/{entryId}, plus the
 * campaign document's `encounter` field ({ active, currentEntryId }), which the DM sets.
 * A player's entry id is their character id, so rolling again replaces it.
 * Not reachable until campaigns exist.
 */
export class CampaignInitiative implements InitiativeTracker {
  readonly available = true;
  private readonly list = signal<WithId<InitiativeEntry>[]>([]);
  private readonly active = signal(false);
  private readonly current = signal<string | null>(null);
  readonly entries = this.list.asReadonly();
  readonly encounterActive = this.active.asReadonly();
  readonly currentEntryId = this.current.asReadonly();
  private readonly stops: (() => void)[] = [];

  constructor(private readonly campaignId: string) {
    const ignore = () => {};
    this.stops.push(
      listen(
        (db) =>
          onSnapshot(
            query(collection(db, 'campaigns', campaignId, 'initiative'), orderBy('value', 'desc')),
            (snapshot) =>
              this.list.set(
                snapshot.docs
                  .map((d) => {
                    const data = d.data({ serverTimestamps: 'estimate' });
                    return {
                      ...(data as InitiativeEntry),
                      id: d.id,
                      createdAt: toDate(data['createdAt']),
                    };
                  })
                  .sort((a, b) => b.value - a.value || a.tieBreak - b.tieBreak),
              ),
            ignore,
          ),
        ignore,
      ),
      listen(
        (db) =>
          onSnapshot(
            doc(db, 'campaigns', campaignId),
            (snapshot) => {
              const encounter = snapshot.get('encounter') as
                { active?: boolean; currentEntryId?: string | null } | undefined;
              this.active.set(encounter?.active === true);
              this.current.set(encounter?.currentEntryId ?? null);
            },
            ignore,
          ),
        ignore,
      ),
    );
  }

  async addSelf(entry: {
    characterId: string;
    ownerId: string;
    name: string;
    value: number;
  }): Promise<void> {
    const db = await firestore();
    await setDoc(doc(db, 'campaigns', this.campaignId, 'initiative', entry.characterId), {
      kind: 'player',
      name: entry.name,
      characterId: entry.characterId,
      ownerId: entry.ownerId,
      value: entry.value,
      tieBreak: 0,
      createdAt: serverTimestamp(),
    });
  }

  async leave(characterId: string): Promise<void> {
    const db = await firestore();
    await deleteDoc(doc(db, 'campaigns', this.campaignId, 'initiative', characterId));
  }

  close(): void {
    for (const stop of this.stops) stop();
  }
}
