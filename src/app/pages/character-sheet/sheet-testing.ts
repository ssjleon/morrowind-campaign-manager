/**
 * Spec-only fakes for the character sheet: a Firestore stand-in for CharacterBackend,
 * in-memory log and initiative channels, and the rules data served without HTTP.
 */
import {
  FakeCampaignBackend,
  FakeCustomItemBackend,
  FakeJournalBackend,
  FakeOfferBackend,
  FakeTradeBackend,
} from '../../campaigns/testing';
import { CustomItemBackend } from '../../services/custom-item-backend';
import { JournalBackend } from '../../services/journal-backend';
import { TradeBackend } from '../../services/trade-backend';
import { OfferBackend } from '../../services/offer-backend';
import { CampaignBackend } from '../../services/campaign-backend';
import { Provider, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import {
  CharacterDoc,
  InitiativeEntry,
  InventoryItem,
  CreatureWrites,
  LogEntry,
  NewLogEntry,
  WithId,
} from '../../models';
import {
  CharacterBackend,
  InventoryBatch,
  LevelSave,
  PlayStateToSave,
} from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import {
  ChannelState,
  CombatLog,
  DM_SET_PROBLEM,
  InitiativeTracker,
  SessionChannelsFactory,
} from '../../services/session-channels';
import { ownEntry } from '../../campaigns/encounter-actions';
import { PlayerAddPlan, playerAddPlan, sortedEntries } from '../../campaigns/initiative-order';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import itemsJson from '../../../../public/data/items.json';
import { D20Choice, suggestMode } from '../../rules/roll-mode';
import { RollModeDialogService, RollModeRequest } from './parts/roll-mode-dialog';
import { sheetData } from './logic/testing';

export class FakeSheetBackend {
  readonly docs = new Map<string, WithId<CharacterDoc>>();
  items: WithId<InventoryItem>[] = [];
  /** When set, the next get() fails with this error. */
  failGet: unknown = null;
  /** How many of the next savePlayState calls fail. */
  failSaves = 0;
  private itemListener: ((items: WithId<InventoryItem>[]) => void) | null = null;

  readonly get = vi.fn(async (id: string) => {
    if (this.failGet) throw this.failGet;
    return this.docs.get(id) ?? null;
  });
  readonly listMine = vi.fn(async (uid: string) =>
    [...this.docs.values()].filter((c) => c.ownerId === uid),
  );
  readonly savePlayState = vi.fn(async (_id: string, _state: PlayStateToSave) => {
    if (this.failSaves > 0) {
      this.failSaves--;
      throw new Error('offline');
    }
  });
  readonly watchInventory = vi.fn(
    (_id: string, next: (items: WithId<InventoryItem>[]) => void, _error: () => void) => {
      this.itemListener = next;
      next(this.items);
      return () => (this.itemListener = null);
    },
  );
  readonly setEquipped = vi.fn(async (_c: string, itemId: string, equipped: boolean) => {
    this.setItems(this.items.map((i) => (i.id === itemId ? ({ ...i, equipped } as typeof i) : i)));
  });
  /** When set, the next commitInventory fails with this error. */
  failCommit: unknown = null;
  /** The log the batches write to (the sheet's own log, as in Firestore). */
  log: FakeCombatLog | null = null;
  private created = 0;
  readonly commitInventory = vi.fn(
    async (
      _c: string,
      change: InventoryBatch,
      log: { path: string[]; entry: NewLogEntry },
    ): Promise<void> => {
      if (this.failCommit) {
        const error = this.failCommit;
        this.failCommit = null;
        throw error;
      }
      let items = this.items
        .filter((i) => !(change.remove ?? []).includes(i.id))
        .map((i) => {
          const u = change.update?.find((x) => x.id === i.id);
          if (!u) return i;
          // As in Firestore: durability or shot null removes the field.
          const { durability = i.durability, shot = i.shot, ...fields } = u.change;
          const { durability: _old, shot: _shot, ...rest } = i;
          return {
            ...rest,
            ...fields,
            ...(durability == null ? {} : { durability }),
            ...(shot == null ? {} : { shot }),
          };
        });
      items = [
        ...items,
        ...(change.create ?? []).map((c) => ({
          ...c,
          addedAt: new Date(),
          id: `new-${++this.created}`,
        })),
      ];
      this.setItems(items);
      await this.log?.append(log.entry);
    },
  );

  /** When set, the next learnSpell fails with this error. */
  failLearn: unknown = null;
  /** Writes the play state into the stored document, then the log entry. */
  readonly learnSpell = vi.fn(
    async (id: string, state: PlayStateToSave, log: { path: string[]; entry: NewLogEntry }) => {
      if (this.failLearn) {
        const error = this.failLearn;
        this.failLearn = null;
        throw error;
      }
      const doc = this.docs.get(id);
      if (doc) this.docs.set(id, { ...doc, ...state } as WithId<CharacterDoc>);
      await this.log?.append(log.entry);
    },
  );

  /** When set, the next saveLevel fails with this error. */
  failLevel: unknown = null;
  /** Writes the level change into the stored document, then the log entry. */
  readonly saveLevel = vi.fn(
    async (id: string, change: LevelSave, log: { path: string[]; entry: NewLogEntry }) => {
      if (this.failLevel) {
        const error = this.failLevel;
        this.failLevel = null;
        throw error;
      }
      const doc = this.docs.get(id);
      if (doc) {
        const { playState, ...level } = change;
        this.docs.set(id, { ...doc, ...playState, ...level } as WithId<CharacterDoc>);
      }
      await this.log?.append(log.entry);
    },
  );

  private readonly docListeners = new Map<
    string,
    Set<{ next: (doc: WithId<CharacterDoc> | null) => void; error: (e: unknown) => void }>
  >();
  /** Live: the stored document now and after every setDoc (the DM's party views). */
  readonly watch = vi.fn(
    (id: string, next: (doc: WithId<CharacterDoc> | null) => void, error: (e: unknown) => void) => {
      const listener = { next, error };
      const set = this.docListeners.get(id) ?? new Set();
      set.add(listener);
      this.docListeners.set(id, set);
      next(this.docs.get(id) ?? null);
      return () => set.delete(listener);
    },
  );

  /** Stores a document and tells its listeners, like a new snapshot. */
  setDoc(doc: WithId<CharacterDoc>): void {
    this.docs.set(doc.id, doc);
    for (const l of [...(this.docListeners.get(doc.id) ?? [])]) l.next(doc);
  }

  /** Fails the listeners of a document (e.g. permission-denied once access is gone). */
  failWatch(id: string, error: unknown): void {
    for (const l of [...(this.docListeners.get(id) ?? [])]) l.error(error);
  }

  /** How many listeners of a document are open. */
  watchers(id: string): number {
    return this.docListeners.get(id)?.size ?? 0;
  }

  /** Every write method called so far (read-only checks expect none). */
  writes(): string[] {
    const methods = {
      savePlayState: this.savePlayState,
      setEquipped: this.setEquipped,
      commitInventory: this.commitInventory,
      learnSpell: this.learnSpell,
      saveLevel: this.saveLevel,
    };
    return Object.entries(methods).flatMap(([name, fn]) => (fn.mock.calls.length ? [name] : []));
  }

  setItems(items: WithId<InventoryItem>[]): void {
    this.items = items;
    this.itemListener?.(items);
  }
}

/** A journal kept in memory, newest first. */
export class FakeCombatLog implements CombatLog {
  private readonly list = signal<WithId<LogEntry>[]>([]);
  readonly entries = this.list.asReadonly();
  readonly state = signal<ChannelState>('ready').asReadonly();
  private ids = 0;
  readonly append = vi.fn(async (entry: NewLogEntry) => {
    this.list.update((all) => [
      { ...entry, id: `log-${++this.ids}`, createdAt: new Date() },
      ...all,
    ]);
  });
  close(): void {}
}

/** Answers the roll's choice at once with the pre-selected mode; a spec can answer otherwise. */
/**
 * An in-memory initiative order. `available` follows the character's campaign (set by the
 * factory below); `active` and `list` are set by the spec.
 */
export class FakeInitiative implements InitiativeTracker {
  available = false;
  readonly active = signal(false);
  readonly list = signal<WithId<InitiativeEntry>[]>([]);
  readonly status = signal<ChannelState>('ready');
  readonly state = this.status.asReadonly();
  readonly entries = this.list.asReadonly();
  readonly encounterActive = this.active.asReadonly();
  /** When set, the next write fails with this error. */
  failWrite: unknown = null;
  readonly writes: { op: 'add' | 'leave'; id: string; value?: number }[] = [];
  readonly creatureWrites: CreatureWrites[] = [];

  plan(characterId: string, value: number): PlayerAddPlan {
    return playerAddPlan(this.list(), characterId, value);
  }

  async addSelf(character: { id: string; ownerId: string; name: string }, value: number) {
    this.check();
    const plan = this.plan(character.id, value);
    if (plan.kind === 'dmSet') throw new Error(DM_SET_PROBLEM);
    const entry = ownEntry(character, value, plan.order);
    const moved = new Map(
      (plan.kind === 'replace' ? (plan.creatures ?? []) : []).map((c) => [c.id, c.order]),
    );
    this.writes.push({ op: 'add', id: character.id, value });
    this.list.update((list) =>
      sortedEntries([
        ...list
          .filter((e) => e.id !== character.id)
          .map((e) => (moved.has(e.id) ? { ...e, value, order: moved.get(e.id)! } : e)),
        { ...entry, id: character.id, kind: 'character', updatedAt: null },
      ]),
    );
  }

  async writeCreatures(writes: CreatureWrites): Promise<void> {
    this.check();
    this.creatureWrites.push(writes);
    const bars = new Map(writes.bars.map(({ id, ...change }) => [id, change]));
    this.list.update((list) =>
      sortedEntries([
        ...list
          .filter((e) => !writes.remove.includes(e.id))
          .map((e) => (e.kind === 'creature' && bars.has(e.id) ? { ...e, ...bars.get(e.id)! } : e)),
        ...writes.add.map((a) => ({ kind: 'creature' as const, updatedAt: null, ...a })),
      ]),
    );
  }

  async leave(characterId: string): Promise<void> {
    this.check();
    this.writes.push({ op: 'leave', id: characterId });
    this.list.update((list) =>
      list.filter((e) => e.kind === 'enemy' || e.characterId !== characterId),
    );
  }

  close(): void {}

  private check(): void {
    if (!this.failWrite) return;
    const error = this.failWrite;
    this.failWrite = null;
    throw error;
  }
}

export class FakeRollMode {
  readonly isOpen = signal(false).asReadonly();
  readonly ask = vi.fn(async (data: RollModeRequest): Promise<D20Choice | null> => ({
    mode: data.fixedMode ?? suggestMode(data.sources).mode,
  }));
}

/** The providers a sheet spec needs; returns the fakes to inspect. */
export function sheetProviders() {
  const backend = new FakeSheetBackend();
  const log = new FakeCombatLog();
  const initiative = new FakeInitiative();
  const trackerFor = (campaignId: string | null) => {
    initiative.available = campaignId !== null;
    return initiative;
  };
  backend.log = log;
  const confirm = {
    ask: vi.fn(async () => true),
    choose: vi.fn(async (): Promise<string | null> => null),
  };
  const rollMode = new FakeRollMode();
  const campaigns = new FakeCampaignBackend();
  const offers = new FakeOfferBackend();
  const trades = new FakeTradeBackend();
  const customItems = new FakeCustomItemBackend();
  const journal = new FakeJournalBackend();
  const files: Record<string, unknown> = {
    ...sheetData,
    items: itemsJson,
    races: { races: sheetData.races },
    classes: {
      classes: sheetData.classes,
      casterTracks: sheetData.casterTracks,
      shouts: sheetData.shouts,
    },
    birthsigns: { birthsigns: sheetData.birthsigns },
  };
  const providers: Provider[] = [
    { provide: CharacterBackend, useValue: backend },
    { provide: AuthService, useValue: { user: signal({ uid: 'alice' }) } },
    { provide: RulesDataService, useValue: { load: (file: string) => of(files[file]) } },
    {
      provide: SessionChannelsFactory,
      useValue: {
        open: (c: { campaignId?: string | null }) => ({
          log,
          initiative: trackerFor(c.campaignId ?? null),
        }),
        initiative: trackerFor,
      },
    },
    { provide: ConfirmService, useValue: confirm },
    { provide: RollModeDialogService, useValue: rollMode },
    { provide: CampaignBackend, useValue: campaigns.asBackend() },
    { provide: OfferBackend, useValue: offers.asBackend() },
    { provide: TradeBackend, useValue: trades.asBackend() },
    { provide: JournalBackend, useValue: journal.asBackend() },
    { provide: CustomItemBackend, useValue: customItems.asBackend() },
  ];
  return {
    backend,
    log,
    initiative,
    confirm,
    rollMode,
    campaigns,
    offers,
    trades,
    customItems,
    journal,
    files,
    providers,
  };
}
