import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { BestiaryEntry } from '../../campaigns/bestiary';
import {
  addEnemies,
  dmCharacterEntry,
  editEntry,
  moveChanges,
  revealChange,
  sortChanges,
} from '../../campaigns/encounter-actions';
import { notRolled, publicName, sortedEntries } from '../../campaigns/initiative-order';
import { runLoad } from '../../campaigns/load-prepared';
import {
  LoadChoice,
  loadSteps,
  resolveEnemies,
  shownCount,
} from '../../campaigns/prepared-encounters';
import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import {
  Campaign,
  EnemyDetails,
  Encounter,
  EntryChange,
  InitiativeEntry,
  LoadedEncounters,
  PreparedEncounter,
  WithId,
} from '../../models';
import { rollCreatureInitiative } from '../../rules/creature-initiative';
import { CampaignBackend } from '../../services/campaign-backend';
import { InitiativeBackend } from '../../services/initiative-backend';
import { BestiaryService } from '../../encounters/bestiary.service';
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
  private stops: (() => void)[] = [];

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

  readonly running = computed(() => !!this.encounter());

  readonly rows = computed<OrderRow[]>(() => {
    const list = sortedEntries(this.entries());
    const details = new Map(this.details().map((d) => [d.id, d]));
    const members = this.campaign()?.members ?? {};
    const sources = new Map((this.bestiary() ?? []).map((b) => [b.key, b]));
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
        };
      }
      const d = details.get(e.id);
      return {
        id: e.id,
        kind: e.kind,
        value: e.value,
        name: d?.name ?? publicName(e, list),
        publicName: publicName(e, list),
        revealed: e.name !== null,
        subtitle: d ? (sources.get(d.sourceKey)?.subtitle ?? d.baseName) : '',
        dmSet: false,
        canReroll: !!d,
        departed: false,
      };
    });
  });

  /** Party members not in the order yet. */
  readonly notRolled = computed(() => notRolled(this.campaign()?.members ?? {}, this.entries()));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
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

  end(): Promise<boolean> {
    return this.run('end', 'Ending the encounter', async () => {
      await this.backend.endEncounter(this.id);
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
    const resolved = resolveEnemies(prepared.enemies, bestiary);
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

  reveal(id: string, revealed: boolean): Promise<boolean> {
    const d = this.details().find((x) => x.id === id);
    if (!d) return Promise.resolve(false);
    return this.write(
      `reveal:${id}`,
      revealed ? 'Revealing an enemy' : 'Hiding an enemy',
      [revealChange(id, d, revealed)],
      revealed ? `Players now see ${d.name}.` : `${d.name} is hidden from players again.`,
    );
  }

  /** Drag or Move up / Move down: `toIndex` is the new position in the whole order. */
  move(id: string, toIndex: number): Promise<boolean> {
    const changes = moveChanges(this.entries(), id, toIndex);
    if (!changes.length) return Promise.resolve(true);
    // Shown at once; the listener brings the saved order back (or the old one on failure).
    const name = this.rows().find((r) => r.id === id)?.name ?? 'The entry';
    this.applyLocally(changes);
    return this.write(
      `move:${id}`,
      'Moving an entry',
      changes,
      `${name} moved to ${ordinal(toIndex + 1)}.`,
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

  remove(row: OrderRow): Promise<boolean> {
    return this.run(`remove:${row.id}`, 'Removing an entry', async () => {
      await this.backend.remove(this.id, row.id, row.kind);
      this.status.set(`${row.name} was removed from the order.`);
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
      this.error.set(`${context} didn't work: ${reportWriteError(context, error)}`);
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
