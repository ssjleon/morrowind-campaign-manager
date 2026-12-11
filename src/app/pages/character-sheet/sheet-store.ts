import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import { computed, DestroyRef, inject, Injectable, PendingTasks, signal } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { Character, InventoryItem, ItemsData, WithId } from '../../models';
import { KnownEffect, knownEffects, potionTable } from '../../rules/alchemy';
import { withoutPoison } from '../../rules/poisons';
import { buildCatalog, CatalogEntry, indexCatalog } from '../../rules/catalog';
import { withCustomEntries } from '../../rules/enchanting';
import { entryOf, equipProblem } from '../../rules/equipment';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import {
  ChannelState,
  CombatLog,
  InitiativeTracker,
  NoInitiative,
  logCollectionPath,
  SessionChannelsFactory,
} from '../../services/session-channels';
import { Autosaver } from './autosave';
import { ActionResult, LogLine, settle } from './logic/actions';
import { InventoryResult, longRestCharges } from './logic/armory-actions';
import { deriveSheet, SheetData, SheetState, SheetView } from './logic/derive';
import { LevelChange, LevelInput } from './logic/level-wizard';

/** Whether the catalog includes items.json yet. */
export type CatalogState = 'base' | 'loading' | 'full' | 'error';

export type SheetStatus = 'loading' | 'ready' | 'draft' | 'missing' | 'error';

/** A character with no channels open yet (before loading). */
const NO_LOG: CombatLog = {
  entries: signal([]).asReadonly(),
  state: signal<ChannelState>('loading').asReadonly(),
  append: async () => {},
  close: () => {},
};

/**
 * The character sheet's state, provided by the page: the character, its play state, the
 * inventory, the rules data and the derived numbers (`view`), plus the journal and
 * initiative channels.
 *
 * Every player action goes through `apply()`: the new play state is clamped to the new
 * maximums, autosaved (1 s debounce, retries) and logged.
 */
@Injectable()
export class SheetStore {
  private readonly backend = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);
  private readonly auth = inject(AuthService);
  private readonly channelsFactory = inject(SessionChannelsFactory);
  private readonly armory = inject(ArmoryCatalogService);
  private readonly pendingTasks = inject(PendingTasks);

  readonly status = signal<SheetStatus>('loading');
  readonly character = signal<WithId<Character> | null>(null);
  readonly data = signal<SheetData | null>(null);
  readonly state = signal<SheetState | null>(null);
  readonly items = signal<WithId<InventoryItem>[]>([]);
  readonly inventoryState = signal<ChannelState>('loading');
  /** The Armory catalog: weapons and armor at first, items.json once it is needed. */
  readonly catalogEntries = signal<CatalogEntry[]>([]);
  private readonly spellsById = computed(
    () => new Map((this.data()?.spells.spells ?? []).map((s) => [s.id, s])),
  );
  /** The catalog index, plus one entry per player-made item (its custom name and enchantment). */
  readonly catalog = computed(() =>
    withCustomEntries(indexCatalog(this.catalogEntries()), this.items(), this.spellsById()),
  );
  readonly catalogState = signal<CatalogState>('base');
  /** items.json itself, once the full catalog is loaded (the potion tables for alchemy). */
  readonly itemsData = signal<ItemsData | null>(null);
  readonly potionTable = computed(() => {
    const items = this.itemsData();
    return items ? potionTable(items) : null;
  });

  /**
   * An ingredient's effects as the character sees them: known by training or learned, the
   * rest null ("???"). Reads the view and the play state, so callers inside computed()
   * update when either changes.
   */
  knownEffectsOf(entry: CatalogEntry): KnownEffect[] {
    return knownEffects(
      entry.id,
      entry.ingredientEffects ?? [],
      this.view()?.alchemy.knownCount ?? 1,
      this.state()?.learnedIngredientEffects ?? {},
    );
  }
  /** One-off messages for the page's live region (e.g. a failed log write). */
  readonly notice = signal<string | null>(null);

  readonly log = signal<CombatLog>(NO_LOG);
  readonly initiative = signal<InitiativeTracker>(new NoInitiative());

  private readonly autosaver = new Autosaver(() => this.save(), 'Saving the character sheet');
  readonly saveState = this.autosaver.state;
  readonly saveError = this.autosaver.error;
  private stopInventory: (() => void) | null = null;

  /** Every number on the sheet; null until loaded, or if the rules data doesn't match. */
  readonly view = computed<SheetView | null>(() => {
    const character = this.character();
    const state = this.state();
    const data = this.data();
    if (!character || !state || !data) return null;
    try {
      return deriveSheet(character, state, this.items(), data, this.catalog());
    } catch {
      return null;
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.autosaver.destroy();
      this.stopInventory?.();
      this.log().close();
      this.initiative().close();
    });
  }

  /** Loads the character and the rules data, then opens the inventory and log listeners. */
  async load(id: string): Promise<void> {
    this.status.set('loading');
    let found;
    let data: SheetData;
    try {
      [found, data] = await Promise.all([this.backend.get(id), this.loadData()]);
    } catch (error) {
      this.status.set(
        (error as { code?: string }).code === 'permission-denied' ? 'missing' : 'error',
      );
      return;
    }
    if (!found || found.status === 'deleting') return this.status.set('missing');
    if (found.status === 'draft') return this.status.set('draft');

    const character = found as WithId<Character>;
    const {
      resources,
      gold,
      knownSpells,
      attributeDamage,
      effects,
      conditions,
      powerUses,
      notes,
      learnedIngredientEffects,
      weaponPoisons,
    } = character;
    this.data.set(data);
    this.catalogEntries.set(buildCatalog(data.weapons, data.armor, null));
    this.character.set(character);
    this.state.set({
      resources,
      gold,
      knownSpells,
      attributeDamage,
      effects,
      conditions,
      powerUses,
      notes,
      learnedIngredientEffects,
      weaponPoisons,
    });
    if (!this.view()) return this.status.set('error');

    const channels = this.channelsFactory.open(character);
    this.log.set(channels.log);
    this.initiative.set(channels.initiative);
    this.stopInventory = this.backend.watchInventory(
      id,
      // Items change AC, attacks and the load, never a pool's maximum, so nothing to clamp.
      (items) => {
        this.items.set(items);
        this.inventoryState.set('ready');
        // An item from items.json (enchanted, clothing, potions...) needs the full catalog.
        const catalog = this.catalog();
        if (items.some((i) => !catalog.has(i.catalogId))) void this.loadFullCatalog();
      },
      () => this.inventoryState.set('error'),
    );
    this.status.set('ready');
  }

  private loadData(): Promise<SheetData> {
    const load = this.rulesData;
    return firstValueFrom(
      forkJoin({
        races: load.load('races'),
        classes: load.load('classes'),
        birthsigns: load.load('birthsigns'),
        skills: load.load('skills'),
        spells: load.load('spells'),
        weapons: load.load('weapons'),
        armor: load.load('armor'),
        rules: load.load('rules'),
      }),
    ).then((files) => ({
      ...files,
      races: files.races.races,
      classes: files.classes.classes,
      casterTracks: files.classes.casterTracks,
      shouts: files.classes.shouts,
      birthsigns: files.birthsigns.birthsigns,
    }));
  }

  /**
   * Loads items.json into the catalog (once): when the Armory opens, or when the
   * inventory holds an item the plain weapons and armor don't have.
   */
  async loadFullCatalog(): Promise<void> {
    if (this.catalogState() === 'full' || this.catalogState() === 'loading') return;
    this.catalogState.set('loading');
    // A pending task, so the app (and whenStable() in specs) counts the load as work.
    const done = this.pendingTasks.add();
    try {
      const [entries, items] = await Promise.all([this.armory.load(), this.armory.items()]);
      this.catalogEntries.set(entries);
      this.itemsData.set(items);
      this.catalogState.set('full');
    } catch (error) {
      console.error('[armory] Loading items.json failed', error);
      this.catalogState.set('error');
    } finally {
      done();
    }
  }

  /**
   * Applies a player action. Returns the problem to show (nothing changes), or null once
   * the new state is set, queued for saving and logged.
   */
  apply(result: ActionResult): string | null {
    if ('problem' in result) return result.problem;
    const character = this.character();
    const data = this.data();
    if (!character || !data) return 'The sheet is still loading';
    const next = result.state;
    const view = deriveSheet(character, next, this.items(), data, this.catalog());
    this.state.set(settle(next, view));
    this.autosaver.touch();
    void this.writeLog(result.log);
    return null;
  }

  /** Notes are saved like the rest, but not logged. */
  setNotes(notes: string): void {
    const state = this.state();
    if (!state || state.notes === notes) return;
    this.state.set({ ...state, notes });
    this.autosaver.touch();
  }

  /** Adds a line to the journal (rolls, rests, items...). */
  async writeLog(line: LogLine): Promise<void> {
    const character = this.character();
    const uid = this.auth.user()?.uid;
    if (!character || !uid) return;
    try {
      await this.log().append({
        ...line,
        authorId: uid,
        characterId: character.id,
        characterName: character.name,
      });
    } catch (error) {
      this.notice.set(
        `Couldn't write to the journal: ${reportWriteError('Writing the journal', error)}`,
      );
    }
  }

  /** Why the item can't be equipped now, or null. */
  equipProblem(item: WithId<InventoryItem>): string | null {
    return equipProblem(this.items(), item, this.catalog(), this.view()?.proficiencies);
  }

  /** Equips or unequips an item (saved straight away, not logged). */
  async setEquipped(item: WithId<InventoryItem>, equipped: boolean): Promise<string | null> {
    const character = this.character();
    if (!character) return null;
    if (equipped) {
      const problem = this.equipProblem(item);
      if (problem) return problem;
    }
    // Sheathing a coated weapon wipes the poison: one batch with the play state.
    const poison = this.state()?.weaponPoisons[item.id];
    if (!equipped && poison) {
      const name = entryOf(item, this.catalog())?.name ?? 'the weapon';
      return this.commitInventory({
        commit: {
          update: [{ id: item.id, change: { equipped: false } }],
          poisons: withoutPoison(this.state()!.weaponPoisons, item.id),
          log: {
            kind: 'item',
            text: `${character.name} sheathed ${name}: the ${poison.name} on it is wiped off`,
            detail: null,
            flag: null,
          },
        },
      });
    }
    try {
      await withTimeout(this.backend.setEquipped(character.id, item.id, equipped));
      return null;
    } catch (error) {
      return `Couldn't change your equipment: ${reportWriteError('Equipping an item', error)}`;
    }
  }

  /**
   * Writes an inventory action (rules: logic/armory-actions.ts) as one batch: the items,
   * the gold when buying, and the log entry, all or nothing. Returns the problem to show,
   * or null once it's saved.
   *
   * Buying changes gold, which the autosaver also saves: pending sheet changes are sent
   * first, and the new gold is set here before the batch, so no later autosave can write
   * the old amount back. If the batch fails, the gold goes back. Learned ingredient
   * effects and weapon poisons are play state too, and are handled the same way.
   */
  async commitInventory(result: InventoryResult): Promise<string | null> {
    if ('problem' in result) return result.problem;
    const character = this.character();
    const uid = this.auth.user()?.uid;
    const state = this.state();
    if (!character || !uid || !state) return 'The sheet is still loading';
    const { commit } = result;

    const patch: Partial<SheetState> = {};
    if (commit.gold !== undefined) patch.gold = commit.gold;
    if (commit.learned !== undefined) patch.learnedIngredientEffects = commit.learned;
    if (commit.poisons !== undefined) patch.weaponPoisons = commit.poisons;
    let playState: SheetState | undefined;
    if (Object.keys(patch).length) {
      await withTimeout(this.autosaver.flush()).catch(() => undefined);
      playState = { ...this.state()!, ...patch };
      this.state.set(playState);
    }
    try {
      await withTimeout(
        this.backend.commitInventory(
          character.id,
          { create: commit.create, update: commit.update, remove: commit.remove, playState },
          {
            path: logCollectionPath(character),
            entry: {
              ...commit.log,
              text: commit.log.text.slice(0, 300),
              detail: commit.log.detail?.slice(0, 500) ?? null,
              authorId: uid,
              characterId: character.id,
              characterName: character.name,
            },
          },
        ),
      );
      return null;
    } catch (error) {
      if (playState) {
        const before = Object.fromEntries(
          Object.keys(patch).map((k) => [k, state[k as keyof SheetState]]),
        ) as Partial<SheetState>;
        this.state.set({ ...this.state()!, ...before });
        this.autosaver.touch();
      }
      return reportWriteError('Changing the inventory', error);
    }
  }

  /** What the Level dialog works on (logic/level-wizard.ts), or null while loading. */
  levelInput(): LevelInput | null {
    const character = this.character();
    const state = this.state();
    const data = this.data();
    if (!character || !state || !data) return null;
    return { character, state, items: this.items(), data, catalog: this.catalog() };
  }

  /**
   * Saves a level change (up or down) as one batch: the level, the level history, the
   * remembered levels, the play state with the new resources, and the journal entry. It is
   * shown at once and undone if the write fails. Returns the problem to show, or null.
   */
  async changeLevel(change: LevelChange): Promise<string | null> {
    const character = this.character();
    const uid = this.auth.user()?.uid;
    if (!character || !uid || !this.state()) return 'The sheet is still loading';
    // Pending sheet changes go first, so the batch carries the latest play state.
    await withTimeout(this.autosaver.flush()).catch(() => undefined);
    const stateBefore = this.state()!;
    const playState: SheetState = { ...stateBefore, resources: change.state.resources };
    this.character.set({
      ...character,
      level: change.level,
      levelHistory: change.levelHistory,
      rememberedLevels: change.rememberedLevels,
    });
    this.state.set(playState);
    try {
      await withTimeout(
        this.backend.saveLevel(
          character.id,
          {
            level: change.level,
            levelHistory: change.levelHistory,
            rememberedLevels: change.rememberedLevels,
            playState,
          },
          {
            path: logCollectionPath(character),
            entry: {
              ...change.log,
              text: change.log.text.slice(0, 300),
              detail: change.log.detail?.slice(0, 500) ?? null,
              authorId: uid,
              characterId: character.id,
              characterName: character.name,
            },
          },
        ),
      );
      return null;
    } catch (error) {
      this.character.set(character);
      this.state.set({ ...this.state()!, resources: stateBefore.resources });
      return `Couldn't change the level: ${reportWriteError('Changing the level', error)}`;
    }
  }

  /** After a long rest: enchanted items regain 1 use, or 2 when proficient in Enchant. */
  async longRestCharges(): Promise<string | null> {
    const view = this.view();
    if (!view) return null;
    const proficient = view.skills.find((s) => s.skill.id === 'enchant')?.proficient ?? false;
    const catalog = this.catalog();
    const result = longRestCharges(this.items(), (i) => entryOf(i, catalog), proficient);
    return result ? this.commitInventory(result) : null;
  }

  /** For unsavedChangesGuard: false while a change hasn't reached Firestore. */
  hasUnsavedChanges(): boolean {
    return this.autosaver.hasUnsavedChanges();
  }

  flush(): Promise<void> {
    return this.autosaver.flush();
  }

  private async save(): Promise<void> {
    const character = this.character();
    const state = this.state();
    if (!character || !state) return;
    await this.backend.savePlayState(character.id, state);
  }
}
