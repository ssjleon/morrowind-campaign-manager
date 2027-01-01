import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BestiaryColor, BestiaryEntry } from '../../campaigns/bestiary';
import {
  addConditionUpdate,
  damagePreview,
  damageUpdate,
  EnemyContext,
  enemyHealthOf,
  EnemyNow,
  EnemyRefusal,
  EnemyUpdate,
  healUpdate,
  poolUpdate,
  removeConditionUpdate,
  revealUpdate,
  ZeroChoice,
} from '../../campaigns/enemy-actions';
import { EnemyBlock } from '../../campaigns/stat-block';
import {
  addEnemies,
  dmCharacterEntry,
  editEntry,
  moveChanges,
  sortChanges,
} from '../../campaigns/encounter-actions';
import {
  creaturesInOrder,
  groupOf,
  notRolled,
  publicName,
  sortedEntries,
} from '../../campaigns/initiative-order';
import { runLoad } from '../../campaigns/load-prepared';
import {
  LoadChoice,
  loadSteps,
  resolveEnemies,
  shownCount,
} from '../../campaigns/prepared-encounters';
import { reportWriteError, WriteTimeoutError, withTimeout } from '../../core/firestore-errors';
import {
  Campaign,
  ConditionId,
  ConditionRule,
  DmRoll,
  EnemyDetails,
  EnemyHealth,
  EnemyInitiativeEntry,
  Encounter,
  EntryChange,
  InitiativeEntry,
  LoadedEncounters,
  PreparedEncounter,
  WithId,
} from '../../models';
import { rollCreatureInitiative } from '../../rules/creature-initiative';
import { CreaturePools, PoolChange, poolsOf, SpentPools } from '../../rules/creature-pools';
import { conditionProblem } from '../../rules/enemy-health';
import { CampaignBackend } from '../../services/campaign-backend';
import { EnemyRefusedError, InitiativeBackend } from '../../services/initiative-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { BestiaryService } from '../../encounters/bestiary.service';
import { HealthChange } from '../../encounters/health-form';
import { PoolNote } from '../../encounters/pools-form';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../shared/dice-random';

/** One row of the DM's order: the public entry with what only the DM sees. */
export interface OrderRow {
  id: string;
  kind: InitiativeEntry['kind'];
  value: number;
  /** The real name (enemies: from the hidden details). */
  name: string;
  /** What players see ("Enemy 2" while hidden). */
  publicName: string;
  /** Enemies: whether players see the real name. */
  revealed: boolean;
  /** Enemies: the Bestiary line ("Beasts · level 2"); characters: the player. */
  subtitle: string;
  /** Characters: the DM typed or edited the number. */
  dmSet: boolean;
  /** Enemies: can be re-rolled (its Bestiary entry is known). */
  canReroll: boolean;
  /** A character entry whose character has left the campaign. */
  departed: boolean;
  /** Enemies and creatures: the Bestiary colour (null until it is known, or for characters). */
  color: BestiaryColor | null;
  /** Enemies: the Bestiary key. */
  sourceKey: string | null;
  /** Enemies: Health, state and conditions (null for characters, or while unknown). */
  health: EnemyHealth | null;
  /** Enemies: magicka and fatigue (null for the others, or while the stat block is unknown). */
  pools: CreaturePools | null;
  /** Enemies and creatures: at 0 fatigue. */
  collapsed: boolean;
  /** A player's summon or companion: the bar everyone sees (its Health is the player's). */
  creatureBar: number | null;
  /** The last row of what moves with it: a character's creatures directly behind it. */
  lastOfGroup: string;
}

/** What this tab's last magicka or fatigue change of an enemy left it with. */
interface SavedPools {
  /** The change started from this version of the details; only a newer one replaces it. */
  from: number;
  spent: SpentPools;
}

/** When the details were last written: a Date (the listener) or a Timestamp (a transaction). */
function versionOf(details: EnemyDetails): number {
  const at = details.updatedAt as Date | { toMillis(): number } | null;
  return !at ? -1 : at instanceof Date ? at.getTime() : at.toMillis();
}

export type LoadState = 'loading' | 'ready' | 'error';

/**
 * The DM screen's state (provided by the page): the campaign, the running encounter, the
 * order and the enemies' hidden details, all live; every DM action writes through
 * InitiativeBackend with the pure builders in campaigns/encounter-actions.ts. One action at
 * a time; a failure says why. The app never tracks rounds or turns, only the order.
 */
@Injectable()
export class EncounterStore {
  private readonly campaigns = inject(CampaignBackend);
  private readonly backend = inject(InitiativeBackend);
  private readonly bestiaryService = inject(BestiaryService);
  private readonly random = inject(DICE_RANDOM);
  private readonly confirm = inject(ConfirmService);
  private readonly rulesData = inject(RulesDataService);
  private stops: (() => void)[] = [];

  /** The Basic Rules conditions (names and texts), for enemies' conditions. */
  readonly conditionRules = signal<ConditionRule[]>([]);

  /** undefined while loading, null when it doesn't exist (any more). */
  readonly campaign = signal<WithId<Campaign> | null | undefined>(undefined);
  readonly campaignError = signal(false);
  /** undefined while loading. */
  readonly encounter = signal<Encounter | null | undefined>(undefined);
  readonly entries = signal<WithId<InitiativeEntry>[]>([]);
  readonly details = signal<WithId<EnemyDetails>[]>([]);
  readonly orderState = signal<LoadState>('loading');

  /** DM only: the prepared encounters loaded into the running one (null: none). */
  readonly loaded = signal<LoadedEncounters | null>(null);

  /** The Bestiary list, loaded when Add enemies or a prepared encounter first needs it. */
  readonly bestiary = this.bestiaryService.entries;
  readonly bestiaryState = this.bestiaryService.state;

  /** The action running ('start', 'end', 'add', 'sort', 'move:<id>', ...). */
  readonly busy = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  /** Short confirmations, read out by screen readers. */
  readonly status = signal<string | null>(null);

  /** Enemies whose magicka or fatigue change hasn't finished (also after the 15 s message). */
  readonly poolsSaving = signal<ReadonlySet<string>>(new Set());
  /** The last change's own result, shown next to the control that was pressed. */
  readonly poolResult = signal<(PoolNote & { id: string }) | null>(null);
  private readonly savedPools = signal<ReadonlyMap<string, SavedPools>>(new Map());

  readonly running = computed(() => !!this.encounter());

  readonly rows = computed<OrderRow[]>(() => {
    const list = sortedEntries(this.entries());
    const details = new Map(this.details().map((d) => [d.id, d]));
    const members = this.campaign()?.members ?? {};
    return list.map((e) => {
      if (e.kind === 'character') {
        const member = members[e.ownerId];
        return {
          id: e.id,
          kind: e.kind,
          value: e.value,
          name: e.name,
          publicName: e.name,
          revealed: true,
          subtitle: member ? `Played by ${member.playerName}` : '',
          dmSet: e.dmSet,
          canReroll: false,
          departed: member?.characterId !== e.id,
          color: null,
          sourceKey: null,
          health: null,
          pools: null,
          collapsed: false,
          creatureBar: null,
          lastOfGroup: groupOf(list, e.id).at(-1)!,
        };
      }
      if (e.kind === 'creature') {
        return {
          id: e.id,
          kind: e.kind,
          value: e.value,
          name: e.name,
          publicName: e.name,
          revealed: true,
          subtitle: `Played by ${members[e.ownerId]?.playerName ?? 'a player'}`,
          dmSet: false,
          canReroll: false,
          departed: members[e.ownerId]?.characterId !== e.characterId,
          color: e.color as BestiaryColor | null,
          sourceKey: null,
          health: null,
          pools: null,
          collapsed: e.collapsed ?? false,
          creatureBar: e.bar,
          lastOfGroup: e.id,
        };
      }
      const d = details.get(e.id);
      const source = d ? this.bestiaryService.entry(d.sourceKey) : null;
      const pools = d ? this.poolsNow(d) : null;
      return {
        id: e.id,
        kind: e.kind,
        value: e.value,
        name: d?.name ?? publicName(e, list),
        publicName: publicName(e, list),
        revealed: e.name !== null,
        subtitle: d ? (source?.subtitle ?? d.baseName) : '',
        dmSet: false,
        canReroll: !!d,
        departed: false,
        color: source?.color ?? null,
        sourceKey: d?.sourceKey ?? null,
        health: d ? enemyHealthOf(d, source?.health ?? null) : null,
        pools,
        collapsed: pools?.collapsed ?? e.collapsed ?? false,
        creatureBar: null,
        lastOfGroup: e.id,
      };
    });
  });

  /** Party members not in the order yet. */
  readonly notRolled = computed(() => notRolled(this.campaign()?.members ?? {}, this.entries()));

  /** The DM's recent rolls in this encounter, newest first. */
  readonly rolls = computed(() => this.loaded()?.rolls ?? []);
  /** A roll couldn't be saved (it still shows in the result). */
  readonly rollError = signal<string | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
    // Enemies (and players' creatures) in the order need the Bestiary for their colours, Health and stat blocks.
    effect(() => {
      const enemies = this.entries().some((e) => e.kind !== 'character');
      if (enemies && this.bestiaryState() === 'idle') untracked(() => void this.loadBestiary());
    });
  }

  /** The full stat block of a row's enemy (null until the Bestiary is loaded). */
  blockOf(row: Pick<OrderRow, 'sourceKey'>): EnemyBlock | null {
    return row.sourceKey ? this.bestiaryService.block(row.sourceKey) : null;
  }

  /** The Basic Rules condition name ("Prone"). */
  conditionName(id: ConditionId): string {
    return this.conditionRules().find((c) => c.id === id)?.name ?? id;
  }

  /** Starts watching the campaign, its encounter and the order. */
  open(campaignId: string): void {
    this.stop();
    const failOrder = () => this.orderState.set('error');
    this.stops = [
      this.campaigns.watch(
        campaignId,
        (c) => {
          this.campaign.set(c);
          this.campaignError.set(false);
        },
        () => this.campaignError.set(true),
      ),
      this.backend.watchEncounter(campaignId, (e) => this.encounter.set(e), failOrder),
      this.backend.watchEntries(
        campaignId,
        (list) => {
          this.entries.set(list);
          this.orderState.set('ready');
        },
        failOrder,
      ),
      this.backend.watchEnemies(campaignId, (list) => this.details.set(list), failOrder),
      this.backend.watchLoaded(campaignId, (l) => this.loaded.set(l), failOrder),
    ];
    if (!this.conditionRules().length) {
      firstValueFrom(this.rulesData.load('rules')).then(
        (r) => this.conditionRules.set(r.conditions),
        () => this.conditionRules.set([]),
      );
    }
  }

  private stop(): void {
    this.stops.forEach((stop) => stop());
    this.stops = [];
  }

  /** Loads creatures.json (about 440 KB) the first time the DM wants enemies. */
  async loadBestiary(): Promise<void> {
    await this.bestiaryService.load();
  }

  private get id(): string {
    return this.campaign()!.id;
  }

  start(): Promise<boolean> {
    return this.run('start', 'Starting the encounter', async () => {
      await this.backend.startEncounter(this.id);
      this.status.set('Encounter started. Add enemies, and players can add themselves.');
    });
  }

  /**
   * Ending is a transaction, which the listener only reports once the server answers it (rarely
   * after many seconds), so the screen changes here. Only for the encounter that was ended: one
   * another tab started meanwhile, already reported by the listener, stays.
   */
  end(): Promise<boolean> {
    return this.run('end', 'Ending the encounter', async () => {
      const ended = this.encounter();
      await this.backend.endEncounter(this.id);
      if (this.encounter() === ended) this.encounter.set(null);
      this.status.set('Encounter ended. The order was cleared.');
    });
  }

  /** Adds `count` enemies of one Bestiary entry, each with its own initiative roll. */
  addEnemies(source: BestiaryEntry, count: number): Promise<boolean> {
    return this.run('add', 'Adding enemies', async () => {
      const rolls = Array.from({ length: count }, () =>
        rollCreatureInitiative(source, this.random),
      );
      const ids = await Promise.all(rolls.map(() => this.backend.newId(this.id)));
      const plan = addEnemies({
        entries: this.entries(),
        details: this.details(),
        source,
        rolls: rolls.map((r) => r.total),
        ids,
        lastEnemyNo: this.encounter()?.lastEnemyNo ?? 0,
      });
      await this.backend.addEnemies(this.id, plan.enemies, plan.changes, plan.lastEnemyNo);
      const names = plan.enemies.map((e, i) => `${e.details.name} ${rolls[i].total}`);
      this.status.set(`Added ${names.join(', ')} (hidden from players).`);
    });
  }

  /**
   * Loads a prepared encounter (its enemies rolled, numbered, hidden or shown as prepared).
   * Nothing running: starts one. Running: `choice` says whether to Replace it (the same
   * cleanup as End, then Start) or Add the enemies as reinforcements; null does nothing.
   * The prepared encounter itself is never changed.
   */
  async load(prepared: WithId<PreparedEncounter>, choice: LoadChoice): Promise<boolean> {
    const steps = loadSteps(this.running(), choice);
    if (!steps.length || this.busy()) return false;
    const context = `Loading ${prepared.name}`;
    const bestiary = await this.bestiaryService.load();
    if (!bestiary) {
      this.error.set(`${context} didn't work: couldn't load the Bestiary. Try again.`);
      return false;
    }
    const resolved = resolveEnemies(prepared.enemies, (key) => this.bestiaryService.entry(key));
    if ('problem' in resolved) {
      this.error.set(`${context} didn't work. ${resolved.problem} Edit the encounter first.`);
      return false;
    }
    const progress = { startedEmpty: false };
    const ok = await this.run(`load:${prepared.id}`, context, async () => {
      const added = await runLoad(
        this.backend,
        {
          campaignId: this.id,
          prepared,
          steps,
          sources: resolved.sources,
          current: {
            entries: this.entries(),
            details: this.details(),
            lastEnemyNo: this.encounter()?.lastEnemyNo ?? 0,
            loaded: this.loaded()?.loaded ?? [],
          },
          roll: (source) => rollCreatureInitiative(source, this.random),
        },
        progress,
      );
      const names = added.map((a) => `${a.name} ${a.roll.total}`);
      const shown = shownCount(prepared.enemies);
      this.status.set(
        `Loaded ${prepared.name}` +
          (names.length ? `: ${names.join(', ')}` : ' (no enemies)') +
          (shown ? ` (${shown} shown to players).` : '.'),
      );
    });
    if (!ok && progress.startedEmpty) {
      // Start and the enemies are two writes: say what happened, so the DM can fill it.
      this.error.update(
        (e) => `${e} The encounter was started without its enemies: Load it again and pick Add.`,
      );
    }
    return ok;
  }

  /** The DM types a party member's number (rolled at the table). */
  setMemberNumber(
    member: { characterId: string; ownerId: string; name: string },
    value: number,
  ): Promise<boolean> {
    return this.run(`member:${member.characterId}`, 'Adding to the order', async () => {
      const plan = dmCharacterEntry(this.entries(), member, value);
      await this.backend.setCharacterEntry(this.id, plan.entry, plan.changes);
      this.status.set(`${member.name} is in the order at ${value}.`);
    });
  }

  /** Edits an entry's number and/or name (a character's number becomes set by the DM). */
  edit(id: string, edit: { value?: number; name?: string }): Promise<boolean> {
    return this.write(
      `edit:${id}`,
      'Editing an entry',
      editEntry(this.entries(), id, edit),
      'Saved.',
    );
  }

  /** Rolls an enemy's initiative again and moves it to its new place. */
  reroll(id: string): Promise<boolean> {
    const d = this.details().find((x) => x.id === id);
    if (!d) return Promise.resolve(false);
    const roll = rollCreatureInitiative(d, this.random);
    const changes = editEntry(this.entries(), id, { value: roll.total });
    return this.write(
      `reroll:${id}`,
      'Re-rolling',
      changes,
      `${d.name} re-rolled: ${roll.detail}.`,
    );
  }

  /** Reveal (name, conditions and colour become public) or hide; a transaction. */
  reveal(id: string, revealed: boolean): Promise<boolean> {
    const row = this.rowOf(id);
    if (!row) return Promise.resolve(false);
    return this.changeEnemy(
      `reveal:${id}`,
      revealed ? 'Revealing an enemy' : 'Hiding an enemy',
      row,
      (now, ctx) => revealUpdate(now, ctx, revealed),
    );
  }

  /**
   * Damage after the enemy's defenses. When it would take the enemy to 0 Health the DM is
   * asked first (Remove / Keep as dead / Keep as unconscious; Cancel applies nothing). The
   * write is a transaction on the enemy as it is then, so quick clicks add up.
   */
  async damage(id: string, change: HealthChange): Promise<boolean> {
    const row = this.rowOf(id);
    const block = row ? this.blockOf(row) : null;
    if (!row || !block || this.busy()) return false;
    const input = { ...change, defenses: block.defenses };
    const local = this.nowOf(row.id);
    if (!local) return false;
    const preview = damagePreview(local, this.contextOf(row), input);
    if ('kind' in preview) {
      this.error.set(preview.problem);
      return false;
    }
    let zero: ZeroChoice | null = null;
    if (preview.after === 0 && preview.before > 0) {
      const why = preview.parts.length ? ` (${preview.parts.join('; ')})` : '';
      zero = (await this.confirm.choose({
        title: `${row.name} drops to 0 Health`,
        message: `${preview.before} → 0: ${preview.taken} taken${why}. What happens to it?`,
        choices: [
          { id: 'remove', label: 'Remove from the order', style: 'danger' },
          { id: 'dead', label: 'Keep as dead' },
          { id: 'unconscious', label: 'Keep as unconscious' },
        ],
        cancelLabel: 'Cancel (no damage)',
      })) as ZeroChoice | null;
      if (!zero) return false;
    }
    return this.changeEnemy(`damage:${id}`, 'Dealing damage', row, (now, ctx) =>
      damageUpdate(now, ctx, { ...input, zero }),
    );
  }

  /** Healing, never above the maximum; above 0 the dead or unconscious mark goes. */
  heal(id: string, amount: number): Promise<boolean> {
    const row = this.rowOf(id);
    if (!row) return Promise.resolve(false);
    return this.changeEnemy(`heal:${id}`, 'Healing', row, (now, ctx) =>
      healUpdate(now, ctx, amount),
    );
  }

  /** Adds a condition, unless the stat block's immunities forbid it (with the reason). */
  addCondition(
    id: string,
    condition: { id: ConditionId; source: string | null; duration: string | null },
  ): Promise<boolean> {
    const row = this.rowOf(id);
    const block = row ? this.blockOf(row) : null;
    if (!row || !block) return Promise.resolve(false);
    const name = this.conditionName(condition.id);
    const problem = conditionProblem(condition.id, block.defenses, row.name, name);
    if (problem) {
      this.error.set(problem);
      return Promise.resolve(false);
    }
    return this.changeEnemy(`condition:${id}`, 'Adding a condition', row, (now, ctx) =>
      addConditionUpdate(now, ctx, condition, name),
    );
  }

  removeCondition(id: string, index: number, condition: ConditionId): Promise<boolean> {
    const row = this.rowOf(id);
    if (!row) return Promise.resolve(false);
    return this.changeEnemy(`condition:${id}`, 'Removing a condition', row, (now, ctx) =>
      removeConditionUpdate(now, ctx, index, condition, this.conditionName(condition)),
    );
  }

  /**
   * Spends, restores, regains or pays magicka or fatigue: a transaction on the enemy as it is
   * then. Its own result shows at once (`poolResult`, and the row), because the listener can be
   * silent for many seconds after the page loads and the DM would pay twice. The enemy's magicka
   * and fatigue stay locked until the write has really finished: it may still land after the
   * 15 s message.
   */
  async changePools(id: string, change: PoolChange, key: string): Promise<void> {
    const row = this.rowOf(id);
    const block = row ? this.blockOf(row) : null;
    if (!row || !block || this.busy() || this.poolsSaving().has(id)) return;
    const [campaignId, ctx, rules] = [this.id, this.contextOf(row), this.conditionRules()];
    const say = (ok: boolean, text: string) => this.poolResult.set({ id, key, ok, text });
    this.busy.set(`pools:${id}`);
    this.error.set(null);
    this.status.set(null);
    this.poolResult.set(null);
    this.poolsSaving.update((s) => new Set(s).add(id));

    // What the transaction read, its last attempt: the other pool is unchanged by this one.
    let read: EnemyDetails | null = null;
    const write = this.backend
      .changeEnemy(campaignId, id, (now) => {
        read = now.details;
        return poolUpdate(now, ctx, block, change, rules);
      })
      .then(
        (result) => {
          if (result.kind === 'update' && read) {
            const { magickaSpent, fatigueSpent } = { ...read, ...result.details };
            const saved = { from: versionOf(read), spent: { magickaSpent, fatigueSpent } };
            this.savedPools.update((m) => new Map(m).set(id, saved));
          }
          say(true, `${result.summary}.`);
        },
        (error: unknown) =>
          say(
            false,
            error instanceof EnemyRefusedError
              ? error.message
              : `Nothing was changed: ${reportWriteError('Changing magicka or fatigue', error)}`,
          ),
      )
      .finally(() =>
        this.poolsSaving.update((s) => new Set([...s].filter((other) => other !== id))),
      );
    try {
      await withTimeout(write);
    } catch (error) {
      if (!(error instanceof WriteTimeoutError)) throw error;
      say(false, 'Still saving… Its buttons are back once the database has answered.');
    } finally {
      this.busy.set(null);
    }
  }

  /** What an enemy has left: this tab's own last change until the listener has a newer version. */
  private poolsNow(d: WithId<EnemyDetails>): CreaturePools | null {
    const block = this.bestiaryService.block(d.sourceKey);
    const saved = this.savedPools().get(d.id);
    return block && poolsOf(block, saved && versionOf(d) <= saved.from ? saved.spent : d);
  }

  /** Puts one of the DM's rolls at the top of the encounter's recent rolls (DM only). */
  async saveRoll(roll: DmRoll): Promise<void> {
    const campaign = this.campaign();
    if (!campaign || !this.running()) return;
    this.rollError.set(null);
    try {
      await withTimeout(this.backend.addRoll(campaign.id, roll));
    } catch (error) {
      this.rollError.set(
        `Couldn't save the roll to the list: ${reportWriteError('Saving a roll', error)}`,
      );
    }
  }

  private rowOf(id: string): OrderRow | undefined {
    return this.rows().find((r) => r.id === id && r.kind === 'enemy');
  }

  private nowOf(id: string): EnemyNow | null {
    const details = this.details().find((d) => d.id === id);
    const entry = this.entries().find((e) => e.id === id);
    return details && entry?.kind === 'enemy'
      ? { details, entry: entry as EnemyInitiativeEntry }
      : null;
  }

  private contextOf(row: OrderRow): EnemyContext {
    const source = row.sourceKey ? this.bestiaryService.entry(row.sourceKey) : null;
    return { bestiaryHealth: source?.health ?? null, color: source?.color ?? null };
  }

  /** One enemy change as a transaction (InitiativeBackend.changeEnemy). */
  private changeEnemy(
    key: string,
    context: string,
    row: OrderRow,
    build: (now: EnemyNow, ctx: EnemyContext) => EnemyUpdate | EnemyRefusal,
  ): Promise<boolean> {
    const ctx = this.contextOf(row);
    return this.run(key, context, async () => {
      const result = await this.backend.changeEnemy(this.id, row.id, (now) => build(now, ctx));
      this.status.set(result.summary);
    });
  }

  /** Drag or Move up / Move down: `toIndex` is the new position in the whole order. */
  move(id: string, toIndex: number): Promise<boolean> {
    const changes = moveChanges(this.entries(), id, toIndex);
    if (!changes.length) return Promise.resolve(true);
    // Shown at once; the listener brings the saved order back (or the old one on failure).
    const name = this.rows().find((r) => r.id === id)?.name ?? 'The entry';
    this.applyLocally(changes);
    const place = sortedEntries(this.entries()).findIndex((e) => e.id === id) + 1;
    return this.write(
      `move:${id}`,
      'Moving an entry',
      changes,
      `${name} moved to ${ordinal(place)}.`,
    );
  }

  sort(): Promise<boolean> {
    const changes = sortChanges(this.entries());
    if (!changes.length) {
      this.status.set('Already sorted by initiative.');
      return Promise.resolve(true);
    }
    this.applyLocally(changes);
    return this.write('sort', 'Sorting the order', changes, 'Sorted by initiative.');
  }

  /** A character's creatures leave the order with it. */
  remove(row: OrderRow): Promise<boolean> {
    const creatures =
      row.kind === 'character' ? creaturesInOrder(this.entries(), row.id).map((c) => c.id) : [];
    return this.run(`remove:${row.id}`, 'Removing an entry', async () => {
      await this.backend.remove(this.id, row.id, row.kind, creatures);
      const more = creatures.length ? ' and their creatures were' : ' was';
      this.status.set(`${row.name}${more} removed from the order.`);
    });
  }

  private applyLocally(changes: EntryChange[]): void {
    const orders = new Map(changes.map((c) => [c.id, c.entry?.order]));
    this.entries.update((list) =>
      list.map((e) => {
        const order = orders.get(e.id);
        return order === undefined ? e : { ...e, order };
      }),
    );
  }

  private write(key: string, context: string, changes: EntryChange[], done: string) {
    return this.run(key, context, async () => {
      await this.backend.update(this.id, changes);
      this.status.set(done);
    });
  }

  /** One action at a time; a failure shows its reason. Returns whether it worked. */
  private async run(key: string, context: string, action: () => Promise<void>): Promise<boolean> {
    if (this.busy() || !this.campaign()) return false;
    this.busy.set(key);
    this.error.set(null);
    this.status.set(null);
    try {
      await withTimeout(action());
      return true;
    } catch (error) {
      this.error.set(
        error instanceof EnemyRefusedError
          ? error.message
          : `${context} didn't work: ${reportWriteError(context, error)}`,
      );
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}

/** 1st, 2nd, 3rd, 4th... */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}
