/**
 * Spec-only: an in-memory CampaignBackend for page specs (the rules tests use the real one
 * against the emulator). Live methods call back at once and again after every change.
 */
import {
  Campaign,
  CampaignSettings,
  CustomItem,
  CharacterEntryWrite,
  CreatureWrites,
  DM_ROLLS_KEPT,
  DmRoll,
  EnemyDetails,
  EnemyInitiativeEntry,
  Encounter,
  EntryChange,
  InitiativeEntry,
  JoinPreview,
  JoinRequest,
  JournalEntry,
  JournalText,
  LoadedEncounter,
  LoadedEncounters,
  NewEnemy,
  NewOffer,
  Offer,
  PreparedEncounter,
  PreparedEncounterData,
  SavedCustomItem,
  Trade,
  WithId,
  WrittenEntry,
} from '../models';
import { CampaignBackend } from '../services/campaign-backend';
import { CustomItemBackend } from '../services/custom-item-backend';
import { JournalBackend, JournalQuery } from '../services/journal-backend';
import { AnswerResult, OfferBackend } from '../services/offer-backend';
import type { TradeActor, TradeBackend, TradeResult } from '../services/trade-backend';
import { isOpen, TradePick } from './trades';
import { EnemyRefusedError, InitiativeBackend } from '../services/initiative-backend';
import type { EnemyNow, EnemyRefusal, EnemyUpdate } from './enemy-actions';
import { PreparedBackend, PreparedPlace } from '../services/prepared-backend';
import { previewOf } from './join';

type Listener = () => void;

export const TEST_SETTINGS: CampaignSettings = {
  name: 'The Red Year',
  description: 'Ash falls on Vvardenfell.',
  startingLevel: 1,
  maxPlayers: 4,
  tableRules: 'Spells are bought in town only.',
};

export function testCampaign(overrides: Partial<WithId<Campaign>> = {}): WithId<Campaign> {
  return {
    ...TEST_SETTINGS,
    id: 'camp-1',
    dmId: 'dm',
    dmName: 'Dmitri',
    joinCode: 'ABC234',
    members: {},
    status: 'active',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

export function testRequest(overrides: Partial<JoinRequest> = {}): JoinRequest {
  return {
    characterId: 'char-1',
    ownerId: 'alice',
    campaignId: 'camp-1',
    dmId: 'dm',
    campaignName: TEST_SETTINGS.name,
    code: 'ABC234',
    playerName: 'Alice',
    character: { name: 'Manami', raceId: 'high-elf', sex: 'female', classId: 'mage', level: 1 },
    status: 'pending',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

export class FakeCampaignBackend {
  campaigns = new Map<string, WithId<Campaign>>();
  requests = new Map<string, JoinRequest>();
  calls: string[] = [];
  /** Set to make the next write fail. */
  failNext: Error | null = null;
  private listeners = new Set<Listener>();

  /** As the app sees it (for TestBed providers). */
  asBackend(): CampaignBackend {
    return this as unknown as CampaignBackend;
  }

  add(campaign: WithId<Campaign>): void {
    this.campaigns.set(campaign.id, campaign);
    this.changed();
  }

  setRequest(request: JoinRequest | null, characterId = request?.characterId ?? ''): void {
    if (request) this.requests.set(characterId, request);
    else this.requests.delete(characterId);
    this.changed();
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private live<T>(read: () => T, next: (value: T) => void): () => void {
    const listener = () => next(read());
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  private write(name: string): void {
    this.calls.push(name);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  async newId(): Promise<string> {
    return `camp-${this.campaigns.size + 1}`;
  }

  async preview(code: string): Promise<JoinPreview | null> {
    const c = [...this.campaigns.values()].find(
      (x) => x.joinCode === code && x.status === 'active',
    );
    return c ? previewOf(c.id, c) : null;
  }

  async codeTaken(code: string): Promise<boolean> {
    return (await this.preview(code)) !== null;
  }

  async create(id: string, dm: { uid: string; name: string }, s: CampaignSettings, code: string) {
    this.write(`create(${s.name})`);
    this.add(testCampaign({ ...s, id, dmId: dm.uid, dmName: dm.name, joinCode: code }));
  }

  async get(id: string): Promise<WithId<Campaign> | null> {
    return this.campaigns.get(id) ?? null;
  }

  watch(id: string, next: (c: WithId<Campaign> | null) => void): () => void {
    return this.live(() => this.campaigns.get(id) ?? null, next);
  }

  async listMine(uid: string): Promise<WithId<Campaign>[]> {
    return [...this.campaigns.values()].filter((c) => c.dmId === uid);
  }

  async saveSettings(campaign: WithId<Campaign>, settings: CampaignSettings): Promise<void> {
    this.write(`saveSettings(${settings.name})`);
    this.add({ ...this.campaigns.get(campaign.id)!, ...settings });
  }

  async newCode(campaign: WithId<Campaign>, code: string): Promise<void> {
    this.write(`newCode(${code})`);
    this.add({ ...this.campaigns.get(campaign.id)!, joinCode: code });
  }

  watchRequests(campaignId: string, _dm: string, next: (r: JoinRequest[]) => void): () => void {
    return this.live(
      () =>
        [...this.requests.values()].filter(
          (r) => r.campaignId === campaignId && r.status === 'pending',
        ),
      next,
    );
  }

  async getRequest(characterId: string): Promise<JoinRequest | null> {
    return this.requests.get(characterId) ?? null;
  }

  watchRequest(characterId: string, next: (r: JoinRequest | null) => void): () => void {
    return this.live(() => this.requests.get(characterId) ?? null, next);
  }

  async sendRequest(request: Omit<JoinRequest, 'createdAt' | 'updatedAt'>): Promise<void> {
    this.write(`sendRequest(${request.characterId})`);
    this.setRequest({ ...request, createdAt: null, updatedAt: null });
  }

  async closeRequest(characterId: string): Promise<void> {
    this.write(`closeRequest(${characterId})`);
    this.setRequest(null, characterId);
  }

  async accept(campaign: WithId<Campaign>, request: JoinRequest): Promise<void> {
    this.write(`accept(${request.characterId})`);
    const c = this.campaigns.get(campaign.id)!;
    this.requests.set(request.characterId, { ...request, status: 'accepted' });
    this.add({
      ...c,
      members: {
        ...c.members,
        [request.ownerId]: { characterId: request.characterId, playerName: request.playerName },
      },
    });
  }

  async answer(characterId: string, status: 'declined' | 'closed'): Promise<void> {
    this.write(`answer(${characterId}, ${status})`);
    this.setRequest({ ...this.requests.get(characterId)!, status });
  }

  async removeMember(campaign: WithId<Campaign>, playerId: string): Promise<void> {
    this.write(`removeMember(${playerId})`);
    const c = this.campaigns.get(campaign.id)!;
    const members = { ...c.members };
    delete members[playerId];
    this.add({ ...c, members });
  }

  async leave(character: { id: string; campaignId: string | null }): Promise<void> {
    this.write(`leave(${character.id})`);
  }

  async deleteCampaign(id: string): Promise<void> {
    this.write(`deleteCampaign(${id})`);
    this.campaigns.delete(id);
    this.changed();
  }
}

/**
 * Spec-only: an in-memory InitiativeBackend (one campaign). Live methods call back at once
 * and after every change; writes apply the same changes the real batches would.
 */
export class FakeInitiativeBackend {
  encounter: Encounter | null = null;
  entries = new Map<string, WithId<InitiativeEntry>>();
  details = new Map<string, WithId<EnemyDetails>>();
  loaded: LoadedEncounters | null = null;
  calls: string[] = [];
  /** Set to make the next write fail. */
  failNext: Error | null = null;
  /** The server's messages don't arrive: End isn't reported, only this app's own batches are. */
  silent = false;
  /** Set to keep changeEnemy's answer back until it settles. */
  slow: Promise<void> | null = null;
  /** What watchEncounter last reported (a silent listener keeps it). */
  private reported: Encounter | null = null;
  private nextId = 1;
  private listeners = new Set<Listener>();

  asBackend(): InitiativeBackend {
    return this as unknown as InitiativeBackend;
  }

  private changed(): void {
    for (const l of [...this.listeners]) l();
  }

  private live(call: () => void): () => void {
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  private write(call: string): void {
    this.calls.push(call);
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
  }

  async newId(): Promise<string> {
    return `new-${this.nextId++}`;
  }

  watchEncounter(_c: string, next: (e: Encounter | null) => void): () => void {
    this.reported = this.encounter;
    let last: Encounter | null | undefined;
    // Like onSnapshot: called only when the document it knows has changed.
    return this.live(() => {
      if (this.reported !== last) next((last = this.reported));
    });
  }

  /** A transaction's result isn't reported during the silence (`hold` while it is announced). */
  private hold = false;
  private orderLive(call: () => void): () => void {
    return this.live(() => {
      if (!this.hold) call();
    });
  }

  /** The silence is over: the listeners get the server's current state. */
  catchUp(): void {
    this.silent = false;
    this.reported = this.encounter;
    this.changed();
  }

  watchEntries(_c: string, next: (e: WithId<InitiativeEntry>[]) => void): () => void {
    return this.orderLive(() => next([...this.entries.values()]));
  }

  watchEnemies(_c: string, next: (e: WithId<EnemyDetails>[]) => void): () => void {
    return this.orderLive(() => next([...this.details.values()]));
  }

  watchLoaded(_c: string, next: (l: LoadedEncounters | null) => void): () => void {
    return this.live(() => next(this.loaded));
  }

  async startEncounter(): Promise<void> {
    this.write('startEncounter');
    this.entries.clear();
    this.details.clear();
    this.loaded = null;
    this.encounter = { startedAt: new Date(), updatedAt: new Date(), lastEnemyNo: 0 };
    // A batch: shown at once, also during a silence.
    this.reported = this.encounter;
    this.changed();
  }

  async endEncounter(): Promise<void> {
    this.write('endEncounter');
    this.encounter = null;
    if (!this.silent) this.reported = null;
    this.loaded = null;
    this.entries.clear();
    this.details.clear();
    this.changed();
  }

  async addEnemies(
    _c: string,
    enemies: NewEnemy[],
    changes: EntryChange[],
    lastEnemyNo: number,
    loaded: LoadedEncounter[] | null = null,
  ): Promise<void> {
    this.write(`addEnemies(${enemies.length})`);
    if (this.encounter) this.reported = this.encounter = { ...this.encounter, lastEnemyNo };
    if (loaded) this.loaded = { loaded, rolls: this.loaded?.rolls ?? [], updatedAt: null };
    for (const e of enemies) {
      this.entries.set(e.id, { id: e.id, kind: 'enemy', ...e.entry, updatedAt: null });
      this.details.set(e.id, { id: e.id, ...e.details, updatedAt: null });
    }
    this.apply(changes);
  }

  async setCharacterEntry(
    _c: string,
    entry: CharacterEntryWrite,
    changes: EntryChange[] = [],
  ): Promise<void> {
    this.write(`setCharacterEntry(${entry.characterId}, ${entry.value})`);
    this.entries.set(entry.characterId, {
      id: entry.characterId,
      kind: 'character',
      ...entry,
      updatedAt: null,
    });
    this.apply(changes);
  }

  async writeCreatures(_c: string, writes: CreatureWrites): Promise<void> {
    this.write(
      `writeCreatures(${writes.add.length}, ${writes.bars.length}, ${writes.remove.length})`,
    );
    for (const { id, ...a } of writes.add) {
      this.entries.set(id, { id, kind: 'creature', ...a, updatedAt: null });
    }
    for (const { id, ...change } of writes.bars) {
      const e = this.entries.get(id);
      if (e?.kind === 'creature') this.entries.set(id, { ...e, ...change });
    }
    for (const id of writes.remove) this.entries.delete(id);
    this.changed();
  }

  async update(_c: string, changes: EntryChange[]): Promise<void> {
    if (!changes.length) return;
    this.write(`update(${changes.map((c) => c.id).join(',')})`);
    this.apply(changes);
  }

  /**
   * Like the real transaction: `compute` sees the documents as they are when it runs (not as
   * the caller's screen showed them), and a refusal writes nothing.
   */
  async changeEnemy(
    _c: string,
    id: string,
    compute: (now: EnemyNow) => EnemyUpdate | EnemyRefusal,
  ): Promise<EnemyUpdate> {
    this.write(`changeEnemy(${id})`);
    const details = this.details.get(id);
    const entry = this.entries.get(id);
    if (!details || entry?.kind !== 'enemy') {
      throw new EnemyRefusedError('That enemy is no longer in the order.');
    }
    const result = compute({ details, entry: entry as EnemyInitiativeEntry });
    if (result.kind === 'problem') throw new EnemyRefusedError(result.problem, !!result.changed);
    if (result.kind === 'remove') {
      this.entries.delete(id);
      this.details.delete(id);
    } else {
      const at = new Date((details.updatedAt?.getTime() ?? 0) + 1);
      this.details.set(id, { ...details, ...result.details, updatedAt: at });
      this.entries.set(id, { ...entry, ...result.entry } as WithId<InitiativeEntry>);
    }
    this.hold = this.silent;
    this.changed();
    this.hold = false;
    await this.slow;
    return result;
  }

  async addRoll(_c: string, roll: DmRoll): Promise<void> {
    this.write(`addRoll(${roll.title})`);
    const rolls = [roll, ...(this.loaded?.rolls ?? [])].slice(0, DM_ROLLS_KEPT);
    this.loaded = { loaded: this.loaded?.loaded ?? [], rolls, updatedAt: null };
    this.changed();
  }

  async remove(
    _c: string,
    id: string,
    _kind?: InitiativeEntry['kind'],
    creatures: readonly string[] = [],
  ): Promise<void> {
    this.write(`remove(${[id, ...creatures].join(',')})`);
    for (const each of [id, ...creatures]) this.entries.delete(each);
    this.details.delete(id);
    this.changed();
  }

  private apply(changes: EntryChange[]): void {
    for (const c of changes) {
      const entry = this.entries.get(c.id);
      if (entry && c.entry)
        this.entries.set(c.id, { ...entry, ...c.entry } as WithId<InitiativeEntry>);
      const d = this.details.get(c.id);
      if (d && c.details) this.details.set(c.id, { ...d, ...c.details });
    }
    this.changed();
  }
}

const placeKey = (place: PreparedPlace) =>
  'campaignId' in place ? `campaign:${place.campaignId}` : `library:${place.uid}`;

/** Spec-only: an in-memory PreparedBackend (campaign lists and libraries). */
export class FakePreparedBackend {
  places = new Map<string, Map<string, WithId<PreparedEncounter>>>();
  calls: string[] = [];
  failNext: Error | null = null;
  private nextId = 1;
  private listeners = new Set<Listener>();

  asBackend(): PreparedBackend {
    return this as unknown as PreparedBackend;
  }

  private place(place: PreparedPlace): Map<string, WithId<PreparedEncounter>> {
    const key = placeKey(place);
    if (!this.places.has(key)) this.places.set(key, new Map());
    return this.places.get(key)!;
  }

  /** Puts one in directly (no call recorded). */
  put(place: PreparedPlace, item: WithId<PreparedEncounter>): void {
    this.place(place).set(item.id, item);
    this.changed();
  }

  itemsOf(place: PreparedPlace): WithId<PreparedEncounter>[] {
    return [...this.place(place).values()];
  }

  private changed(): void {
    for (const l of [...this.listeners]) l();
  }

  private write(call: string): void {
    this.calls.push(call);
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
  }

  watch(place: PreparedPlace, next: (list: WithId<PreparedEncounter>[]) => void): () => void {
    const call = () => next(this.itemsOf(place));
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  async list(place: PreparedPlace): Promise<WithId<PreparedEncounter>[]> {
    return this.itemsOf(place);
  }

  async create(place: PreparedPlace, data: PreparedEncounterData): Promise<string> {
    this.write(`create(${placeKey(place)}, ${data.name})`);
    const id = `prep-${this.nextId++}`;
    this.put(place, { id, ...structuredClone(data), createdAt: null, updatedAt: null });
    return id;
  }

  async update(place: PreparedPlace, id: string, data: PreparedEncounterData): Promise<void> {
    this.write(`update(${placeKey(place)}, ${id})`);
    const before = this.place(place).get(id)!;
    this.put(place, { ...before, ...structuredClone(data) });
  }

  async delete(place: PreparedPlace, id: string): Promise<void> {
    this.write(`delete(${placeKey(place)}, ${id})`);
    this.place(place).delete(id);
    this.changed();
  }

  async deleteAll(place: PreparedPlace): Promise<void> {
    this.write(`deleteAll(${placeKey(place)})`);
    this.place(place).clear();
    this.changed();
  }
}

/** Spec-only: an in-memory OfferBackend (one campaign), live. */
/** Trades in memory: only statuses change, no inventory (the rules tests move the items). */
export class FakeTradeBackend {
  trades = new Map<string, WithId<Trade>>();
  calls: string[] = [];
  failNext: Error | null = null;
  private listeners = new Set<Listener>();

  asBackend(): TradeBackend {
    return this as unknown as TradeBackend;
  }

  put(trade: WithId<Trade>): void {
    this.trades.set(trade.id, trade);
    for (const l of [...this.listeners]) l();
  }

  watchMine(_c: string, uid: string, next: (trades: WithId<Trade>[]) => void): () => void {
    const call = () => next([...this.trades.values()].filter((t) => t.players.includes(uid)));
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  private write(call: string): void {
    this.calls.push(call);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  async offer(
    _c: string,
    me: TradeActor,
    to: { uid: string },
    picks: readonly TradePick[],
    text: string,
  ): Promise<void> {
    this.write(`offer(${me.uid} -> ${to.uid}: ${JSON.stringify(picks)}: ${text})`);
  }

  async counter(
    _c: string,
    trade: WithId<Trade>,
    _me: TradeActor,
    picks: readonly TradePick[],
    text: string,
  ): Promise<TradeResult> {
    this.write(`counter(${trade.id}: ${JSON.stringify(picks)}: ${text})`);
    return this.answer(trade, 'countered', null);
  }

  async complete(_c: string, trade: WithId<Trade>, me: TradeActor): Promise<TradeResult> {
    this.write(`complete(${trade.id})`);
    return this.answer(trade, 'completed', me.uid);
  }

  async close(
    _c: string,
    trade: WithId<Trade>,
    me: TradeActor,
    status: 'declined' | 'cancelled',
  ): Promise<TradeResult> {
    this.write(`${status}(${trade.id})`);
    return this.answer(trade, status, me.uid);
  }

  private answer(
    trade: WithId<Trade>,
    status: Trade['status'],
    closedBy: string | null,
  ): TradeResult {
    const now = this.trades.get(trade.id);
    if (!now || !isOpen(now) || now.key !== trade.key) return 'closed';
    this.put({ ...now, status, closedBy });
    return 'done';
  }
}

export class FakeOfferBackend {
  offers = new Map<string, WithId<Offer>>();
  calls: string[] = [];
  failNext: Error | null = null;
  /** What the accepting transaction puts in the inventory. */
  onAccept: (offer: WithId<Offer>) => void = () => {};
  private nextId = 1;
  private listeners = new Set<Listener>();

  asBackend(): OfferBackend {
    return this as unknown as OfferBackend;
  }

  /** Puts one in directly (no call recorded). */
  put(offer: WithId<Offer>): void {
    this.offers.set(offer.id, offer);
    for (const l of [...this.listeners]) l();
  }

  private write(call: string): void {
    this.calls.push(call);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  private live(call: () => void): () => void {
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  watchAll(_c: string, next: (offers: WithId<Offer>[]) => void): () => void {
    return this.live(() => next([...this.offers.values()]));
  }

  watchMine(_c: string, uid: string, next: (offers: WithId<Offer>[]) => void): () => void {
    const mine = (o: Offer) =>
      o.ownerId === uid && (o.status === 'pending' || o.status === 'withdrawn');
    return this.live(() => next([...this.offers.values()].filter(mine)));
  }

  async create(_c: string, offers: readonly NewOffer[]): Promise<void> {
    this.write(`create(${offers.map((o) => `${o.quantity} ${o.item.name}`).join(', ')})`);
    for (const o of offers)
      this.put({
        ...structuredClone(o),
        id: `offer-${this.nextId++}`,
        status: 'pending',
        noted: null,
        createdAt: new Date(),
        updatedAt: null,
      });
  }

  async withdraw(_c: string, id: string): Promise<void> {
    this.write(`withdraw(${id})`);
    this.put({ ...this.offers.get(id)!, status: 'withdrawn' });
  }

  async clear(_c: string, ids: readonly string[]): Promise<void> {
    this.write(`clear(${ids.join(',')})`);
    for (const id of ids) this.offers.delete(id);
    for (const l of [...this.listeners]) l();
  }

  async note(_c: string, id: string): Promise<void> {
    this.write(`note(${id})`);
    const offer = this.offers.get(id)!;
    this.put({ ...offer, noted: offer.status });
  }

  /** Like the real transaction: only a pending offer is answered. */
  private async answer(id: string, status: 'accepted' | 'declined'): Promise<AnswerResult> {
    this.write(`${status}(${id})`);
    const offer = this.offers.get(id);
    if (offer?.status !== 'pending') return 'alreadyAnswered';
    if (status === 'accepted') this.onAccept(offer);
    this.put({ ...offer, status, noted: status });
    return 'done';
  }

  accept(_c: string, id: string): Promise<AnswerResult> {
    return this.answer(id, 'accepted');
  }

  decline(_c: string, id: string): Promise<AnswerResult> {
    return this.answer(id, 'declined');
  }
}

/** Spec-only: an in-memory JournalBackend (one campaign), live, with the rules' player view. */
export class FakeJournalBackend {
  entries: WithId<JournalEntry>[] = [];
  calls: string[] = [];
  queries: JournalQuery[] = [];
  /** Set to make the next write fail. */
  failNext: Error | null = null;
  /** Set to make every listener fail. */
  failWatch: Error | null = null;
  private nextId = 1;
  private listeners = new Set<Listener>();

  asBackend(): JournalBackend {
    return this as unknown as JournalBackend;
  }

  private write(call: string): void {
    this.calls.push(call);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  /** Puts entries in directly, newest first. */
  set(entries: WithId<JournalEntry>[]): void {
    this.entries = entries;
    for (const l of [...this.listeners]) l();
  }

  watch(
    _c: string,
    q: JournalQuery,
    next: (entries: WithId<JournalEntry>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    this.queries.push(q);
    const call = () => {
      if (this.failWatch) return error(this.failWatch);
      next(
        this.entries
          .filter((e) => (q.isDm || !e.secret) && (q.filter === 'all' || e.type === q.filter))
          .slice(0, q.max),
      );
    };
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  async create(
    _c: string,
    author: Pick<WrittenEntry, 'authorId' | 'authorName' | 'characterId'>,
    entry: JournalText,
  ): Promise<void> {
    this.write(`create(${author.authorName}, ${entry.text})`);
    const now = new Date();
    this.set([
      {
        id: `entry-${this.nextId++}`,
        type: 'written',
        ...author,
        ...entry,
        createdAt: now,
        updatedAt: now,
      },
      ...this.entries,
    ]);
  }

  private change(id: string, change: Partial<WrittenEntry>): void {
    this.set(
      this.entries.map((e) => (e.id === id ? ({ ...e, ...change } as WithId<JournalEntry>) : e)),
    );
  }

  async edit(_c: string, id: string, entry: JournalText): Promise<void> {
    this.write(`edit(${id}, ${entry.text})`);
    this.change(id, entry);
  }

  async reveal(_c: string, id: string): Promise<void> {
    this.write(`reveal(${id})`);
    this.change(id, { secret: false });
  }

  async remove(_c: string, id: string): Promise<void> {
    this.write(`remove(${id})`);
    this.set(this.entries.filter((e) => e.id !== id));
  }

  async levelReached(campaignId: string, c: { id: string }, level: number): Promise<void> {
    this.write(`levelReached(${campaignId}, ${c.id}, ${level})`);
  }
}

/** Spec-only: an in-memory CustomItemBackend (one DM's library), live. */
export class FakeCustomItemBackend {
  items = new Map<string, WithId<SavedCustomItem>>();
  calls: string[] = [];
  failNext: Error | null = null;
  private nextId = 1;
  private listeners = new Set<Listener>();

  asBackend(): CustomItemBackend {
    return this as unknown as CustomItemBackend;
  }

  private write(call: string): void {
    this.calls.push(call);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  private changed(): void {
    for (const l of [...this.listeners]) l();
  }

  watch(_uid: string, next: (items: WithId<SavedCustomItem>[]) => void): () => void {
    const call = () => next([...this.items.values()]);
    call();
    this.listeners.add(call);
    return () => this.listeners.delete(call);
  }

  async create(_uid: string, item: CustomItem): Promise<string> {
    this.write(`create(${item.name})`);
    const id = `item-${this.nextId++}`;
    this.items.set(id, { id, item: structuredClone(item), createdAt: null, updatedAt: null });
    this.changed();
    return id;
  }

  async update(_uid: string, id: string, item: CustomItem): Promise<void> {
    this.write(`update(${id})`);
    this.items.set(id, { ...this.items.get(id)!, item: structuredClone(item) });
    this.changed();
  }

  async delete(_uid: string, id: string): Promise<void> {
    this.write(`delete(${id})`);
    this.items.delete(id);
    this.changed();
  }
}
