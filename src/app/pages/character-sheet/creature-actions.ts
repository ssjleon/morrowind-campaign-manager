import {
  computed,
  effect,
  inject,
  Injectable,
  PendingTasks,
  signal,
  untracked,
} from '@angular/core';
import { BestiaryEntry } from '../../campaigns/bestiary';
import { CreatureView, creatureViews, tameable } from '../../campaigns/creatures';
import { reportWriteError } from '../../core/firestore-errors';
import { BestiaryService } from '../../encounters/bestiary.service';
import { HealthChange, HealthResult } from '../../encounters/health-form';
import { PoolNote } from '../../encounters/pools-form';
import { KeptRoll, StatRoller } from '../../encounters/stat-roller';
import { CreatureWrites } from '../../models';
import { PoolChange } from '../../rules/creature-pools';
import { companionsOf, creatureEffects, damageCreature } from '../../rules/creatures';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { ActionResult } from './logic/actions';
import {
  companionStands,
  damageCreatureResult,
  endCreature,
  GONE,
  healCreatureResult,
  NO_STATS,
  tameResult,
} from './logic/creature-results';
import { creaturePoolResult } from './logic/creature-pool-results';
import {
  creatureEntries,
  creatureEntryId,
  OrderMemory,
  planCreatures,
} from './logic/creature-order';
import { newEffectId } from './logic/spell-effects';
import { SheetStore } from './sheet-store';

/**
 * The player's summons and companions (provided by the page): their stat blocks with the
 * character's numbers, Damage / Heal, Dismiss / Release, taming, and their places in the
 * initiative order, which follow by themselves. The Bestiary (creatures.json) loads only once a
 * creature is there or the taming list opens.
 */
@Injectable()
export class CreatureActions {
  private readonly store = inject(SheetStore);
  private readonly bestiary = inject(BestiaryService);
  private readonly confirm = inject(ConfirmService);
  private readonly pendingTasks = inject(PendingTasks);

  readonly bestiaryState = this.bestiary.state;
  /** Why the last action was refused. */
  readonly problem = signal<string | null>(null);
  /** What came of the last magicka or fatigue change, for the creature `id`. */
  readonly poolResult = signal<(PoolNote & { id: string }) | null>(null);

  readonly creatures = computed<CreatureView[]>(() => {
    const view = this.store.view();
    const effects = this.store.state()?.effects ?? [];
    if (!view || !creatureEffects(effects).length) return [];
    return creatureViews(effects, view.creatureOwner, (key) => this.bestiary.block(key));
  });

  /** Beasts the character can tame at this level; empty until the list is loaded. */
  readonly beasts = computed<BestiaryEntry[]>(() => {
    const owner = this.store.view()?.creatureOwner;
    return owner?.limits.companion ? tameable(this.bestiary.entries() ?? [], owner.level) : [];
  });

  private memory: OrderMemory | null = null;
  private memoryOf: unknown = null;

  constructor() {
    effect(() => {
      if (this.creatures().length && this.bestiaryState() === 'idle') untracked(() => this.load());
    });
    effect(() => this.keepOrder());
  }

  load(): void {
    void this.pendingTasks.run(() => this.bestiary.load());
  }

  find(id: string): CreatureView | null {
    return this.creatures().find((c) => c.effect.id === id) ?? null;
  }

  blockOf(beast: BestiaryEntry) {
    return this.bestiary.block(beast.key);
  }

  async damage(id: string, hit: HealthChange): Promise<HealthResult> {
    const creature = this.find(id);
    const view = this.store.view();
    if (!creature || !view) return { ok: false, text: GONE };
    if (!creature.stats) return { ok: false, text: NO_STATS };
    const { effect: c, stats } = creature;
    const d = damageCreature(c, stats.max, hit, stats.block.defenses);
    let zero: 'dies' | 'stands' | null = null;
    if (c.kind === 'companion' && d.after === 0) {
      const stands = companionStands(view);
      const why = d.parts.length ? ` (${d.parts.join('; ')})` : '';
      zero = (await this.confirm.choose({
        title: `${c.name} drops to 0 Health`,
        message: `${d.before} → 0: ${d.taken} taken${why}. If it dies, it is gone and you must tame a new one.`,
        choices: [
          ...(stands ? [{ id: 'stands', label: `Drop to 1 instead (${stands.name})` }] : []),
          { id: 'dies', label: 'It dies', style: 'danger' as const },
        ],
        cancelLabel: 'Cancel (no damage)',
      })) as 'dies' | 'stands' | null;
      if (!zero) return { ok: false, text: 'No damage was dealt.' };
    }
    // The state as it is now: something else may have changed while the question was open.
    const now = this.store.view();
    if (!now) return { ok: false, text: GONE };
    return this.said(damageCreatureResult(this.store.state()!, now, this.find(id), hit, zero));
  }

  async heal(id: string, amount: number): Promise<HealthResult> {
    return this.said(healCreatureResult(this.store.state()!, this.find(id), amount));
  }

  /** Spend, Restore, Regain or a cost button: saved with the sheet, shown at once. */
  changePools(id: string, change: PoolChange, key: string): void {
    const rules = this.store.data()?.rules.conditions ?? [];
    const { result, text } = creaturePoolResult(this.store.state()!, this.find(id), change, rules);
    const problem = this.store.apply(result);
    this.poolResult.set({ id, key, ok: !problem, text: problem ?? `${text}.` });
  }

  /** Dismiss (a summon), End control, or Release (a companion: asks, because it is gone for good). */
  async end(id: string): Promise<void> {
    const creature = this.find(id);
    if (!creature) return;
    if (creature.effect.kind === 'companion') {
      const ok = await this.confirm.ask({
        title: `Release ${creature.effect.name}?`,
        message: 'It leaves for good. You can tame another beast later.',
        confirmLabel: 'Release',
      });
      if (!ok) return;
    }
    this.problem.set(this.store.apply(endCreature(this.store.state()!, id)));
  }

  /** Tames the beast; over the limit, asks which companion it replaces. */
  async tame(beast: BestiaryEntry): Promise<boolean> {
    this.problem.set(null);
    const view = this.store.view();
    if (!view) return false;
    const releases: string[] = [];
    const companions = companionsOf(this.store.state()!.effects);
    while (companions.length - releases.length >= view.creatureOwner.limits.companion) {
      const left = companions.filter((c) => !releases.includes(c.id));
      const picked = await this.confirm.choose({
        title: `Which companion does ${beast.name} replace?`,
        message: 'There is no room for another one. The one you pick leaves for good.',
        choices: left.map((c) => ({ id: c.id, label: `Release ${c.name}` })),
      });
      if (!picked) return false;
      releases.push(picked);
    }
    const problem = this.store.apply(
      tameResult(this.store.state()!, this.store.view()!, beast, newEffectId(), releases),
    );
    this.problem.set(problem);
    return !problem;
  }

  private said(result: ActionResult): HealthResult {
    const problem = this.store.apply(result);
    return { ok: !problem, text: problem ?? ('log' in result ? `${result.log.text}.` : '') };
  }

  // --- Initiative ------------------------------------------------------------------------

  /** Whether the player can put it (back) into the order: its owner is in, it isn't. */
  canAddToOrder(id: string): boolean {
    const character = this.store.character();
    const tracker = this.store.initiative();
    if (!character || this.store.readOnly() || !tracker.encounterActive()) return false;
    const list = tracker.entries();
    return (
      list.some((e) => e.id === character.id) &&
      !list.some((e) => e.id === creatureEntryId(character.id, id))
    );
  }

  async addToOrder(id: string): Promise<void> {
    const character = this.store.character();
    const creature = this.find(id);
    if (!character || !creature?.stats) return;
    const add = creatureEntries(this.store.initiative().entries(), character, [creature]);
    await this.write({ add, bars: [], remove: [] });
  }

  /** Runs whenever the order or a creature changes. */
  private keepOrder(): void {
    const tracker = this.store.initiative();
    const character = this.store.character();
    if (tracker !== this.memoryOf) {
      this.memory = null;
      this.memoryOf = tracker;
    }
    if (this.store.readOnly() || this.store.status() !== 'ready' || !character) return;
    if (!tracker.available || tracker.state() !== 'ready') return;
    const plan = planCreatures(tracker.entries(), character, this.creatures(), this.memory);
    this.memory = plan.memory;
    const { add, bars, remove } = plan.writes;
    if (add.length + bars.length + remove.length) untracked(() => void this.write(plan.writes));
  }

  private async write(writes: CreatureWrites): Promise<void> {
    try {
      await this.store.initiative().writeCreatures(writes);
    } catch (error) {
      const reason = reportWriteError('Writing your creatures in the initiative order', error);
      this.store.notice.set(`Couldn't update your creatures in the initiative order: ${reason}`);
    }
  }
}

/** The player's rolls for their creatures: each goes to the Journal, where the DM sees it. */
@Injectable()
export class CreatureRoller extends StatRoller {
  private readonly store = inject(SheetStore);

  protected conditionRules() {
    return this.store.data()?.rules.conditions ?? [];
  }

  protected save({ title, headline, detail, notes, flag }: KeptRoll): Promise<void> {
    return this.store.writeLog({
      kind: 'roll',
      text: `${title}: ${headline}`,
      detail: [detail, ...notes].join(' · '),
      flag,
    });
  }
}
