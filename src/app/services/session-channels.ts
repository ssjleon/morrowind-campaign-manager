/**
 * Where a character sheet sends its log entries and initiative rolls.
 *
 * - The journal: the character's own characters/{id}/log (also in a campaign until the
 *   campaign journal comes: campaigns/{campaignId}/log, TODO campaign rules in CLAUDE.md).
 * - Initiative: in a campaign, the encounter's order (CampaignInitiative, campaigns part 3);
 *   outside one, none (NoInitiative).
 *
 * The sheet only talks to the CombatLog and InitiativeTracker interfaces, so switching
 * a character to the campaign path needs no change in the sheet.
 *
 * Firestore is imported statically: only the lazy-loaded character sheet uses this file.
 */
import { inject, Injectable, Signal, signal } from '@angular/core';
import {
  addDoc,
  collection,
  DocumentData,
  Firestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { ownEntry } from '../campaigns/encounter-actions';
import {
  creaturesInOrder,
  PlayerAddPlan,
  playerAddPlan,
  sortedEntries,
} from '../campaigns/initiative-order';
import { firestore } from '../core/firebase';
import { InitiativeBackend } from './initiative-backend';
import {
  ChannelOwner,
  CreatureWrites,
  InitiativeEntry,
  LogEntry,
  logCollectionPath,
  NewLogEntry,
  WithId,
} from '../models';

// Moved to the log model (pure, so rules tests and logic can use it); kept here for callers.
export { logCollectionPath, type ChannelOwner };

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

/**
 * The encounter's initiative ORDER as a character's sheet sees it. Only the order: the app
 * never tracks rounds, turns or whose turn it is (CLAUDE.md, permanent).
 */
export interface InitiativeTracker {
  /** False outside a campaign: the drawer says "Join a campaign to use initiative". */
  readonly available: boolean;
  /** The order's listener ('ready' at once when unavailable). */
  readonly state: Signal<ChannelState>;
  /** The order, live, by position (not by number). Empty when unavailable. */
  readonly entries: Signal<WithId<InitiativeEntry>[]>;
  /** Whether the DM has started an encounter: only then can a roll be added. */
  readonly encounterActive: Signal<boolean>;
  /** What "Add to initiative" would do with this roll (add, replace, or set by the DM). */
  plan(characterId: string, value: number): PlayerAddPlan;
  /**
   * Writes the character's own entry with the result of an in-app roll (adding or
   * replacing). Players can't type a number: the value always comes from the roll.
   */
  addSelf(character: { id: string; ownerId: string; name: string }, value: number): Promise<void>;
  /** Writes the character's creatures in the order (character-sheet/creature-keeper.ts). */
  writeCreatures(writes: CreatureWrites): Promise<void>;
  /** Removes the character's own entry from the order, and their creatures'. */
  leave(characterId: string): Promise<void>;
  close(): void;
}

export interface SessionChannels {
  log: CombatLog;
  initiative: InitiativeTracker;
}

/** Opens the channels for a character; tests replace it through DI. */
@Injectable({ providedIn: 'root' })
export class SessionChannelsFactory {
  private readonly initiativeBackend = inject(InitiativeBackend);

  open(character: ChannelOwner): SessionChannels {
    return {
      log: new FirestoreCombatLog(logCollectionPath(character)),
      initiative: this.initiative(character.campaignId ?? null),
    };
  }

  /** The order of the campaign's encounter; none outside a campaign. */
  initiative(campaignId: string | null): InitiativeTracker {
    return campaignId
      ? new CampaignInitiative(campaignId, this.initiativeBackend)
      : new NoInitiative();
  }
}

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

/**
 * Starts a listener once Firestore has loaded; returns the function that stops it, even
 * if it hasn't started yet.
 */
export function listen(start: (db: Firestore) => () => void, onError: (error: unknown) => void) {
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

export function toLogEntry(snapshot: QueryDocumentSnapshot<DocumentData>): WithId<LogEntry> {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return { ...(data as LogEntry), id: snapshot.id, createdAt: toDate(data['createdAt']) };
}

/** Outside a campaign there is no tracker. */
export class NoInitiative implements InitiativeTracker {
  readonly available = false;
  readonly state = signal<ChannelState>('ready').asReadonly();
  readonly entries = signal<WithId<InitiativeEntry>[]>([]).asReadonly();
  readonly encounterActive = signal(false).asReadonly();
  plan(characterId: string, value: number): PlayerAddPlan {
    return playerAddPlan([], characterId, value);
  }
  async addSelf(): Promise<void> {}
  async writeCreatures(): Promise<void> {}
  async leave(): Promise<void> {}
  close(): void {}
}

/**
 * The order of a campaign's encounter: campaigns/{id}/initiative plus whether
 * campaigns/{id}/encounter/current exists. A player's entry id is their character id, so
 * rolling again replaces it (unless the DM set it: dmSet).
 */
export class CampaignInitiative implements InitiativeTracker {
  readonly available = true;
  private readonly list = signal<WithId<InitiativeEntry>[]>([]);
  private readonly active = signal(false);
  private readonly status = signal<ChannelState>('loading');
  readonly entries = this.list.asReadonly();
  readonly encounterActive = this.active.asReadonly();
  readonly state = this.status.asReadonly();
  private readonly stops: (() => void)[];

  constructor(
    private readonly campaignId: string,
    private readonly backend: InitiativeBackend,
  ) {
    const fail = () => this.status.set('error');
    this.stops = [
      backend.watchEntries(
        campaignId,
        (entries) => {
          this.list.set(sortedEntries(entries));
          this.status.set('ready');
        },
        fail,
      ),
      backend.watchEncounter(campaignId, (encounter) => this.active.set(encounter !== null), fail),
    ];
  }

  plan(characterId: string, value: number): PlayerAddPlan {
    return playerAddPlan(this.list(), characterId, value);
  }

  async addSelf(character: { id: string; ownerId: string; name: string }, value: number) {
    const plan = this.plan(character.id, value);
    if (plan.kind === 'dmSet') throw new Error(DM_SET_PROBLEM);
    // Their creatures directly behind them take the new number and move along.
    const creatures = plan.kind === 'replace' ? (plan.creatures ?? []) : [];
    await this.backend.setCharacterEntry(
      this.campaignId,
      ownEntry(character, value, plan.order),
      creatures.map(({ id, order }) => ({ id, entry: { value, order } })),
    );
  }

  writeCreatures(writes: CreatureWrites): Promise<void> {
    return this.backend.writeCreatures(this.campaignId, writes);
  }

  async leave(characterId: string): Promise<void> {
    const creatures = creaturesInOrder(this.list(), characterId).map((c) => c.id);
    await this.backend.remove(this.campaignId, characterId, 'character', creatures);
  }

  close(): void {
    for (const stop of this.stops) stop();
  }
}

/** The DM's read-only party sheet: the order is shown, never written. */
export class ReadOnlyInitiative implements InitiativeTracker {
  readonly available: boolean;
  readonly state: Signal<ChannelState>;
  readonly entries: Signal<WithId<InitiativeEntry>[]>;
  readonly encounterActive: Signal<boolean>;

  constructor(
    private readonly inner: InitiativeTracker,
    private readonly problem: string,
  ) {
    this.available = inner.available;
    this.state = inner.state;
    this.entries = inner.entries;
    this.encounterActive = inner.encounterActive;
  }

  plan(characterId: string, value: number): PlayerAddPlan {
    return this.inner.plan(characterId, value);
  }
  async addSelf(): Promise<void> {
    throw new Error(this.problem);
  }
  async writeCreatures(): Promise<void> {
    throw new Error(this.problem);
  }
  async leave(): Promise<void> {
    throw new Error(this.problem);
  }
  close(): void {
    this.inner.close();
  }
}

/** Thrown when the player tries to replace a number the DM set. */
export const DM_SET_PROBLEM = 'The DM has set your initiative.';
