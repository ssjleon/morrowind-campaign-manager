import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import { computed, DestroyRef, inject, Injectable, PendingTasks, signal } from '@angular/core';
import { AuthService } from '../../core/auth.service';
import {
  Campaign,
  Character,
  CharacterDoc,
  InventoryItem,
  ItemsData,
  journalWrite,
  LOG_DETAIL_MAX,
  LOG_TEXT_MAX,
  PlayEffect,
  WithId,
} from '../../models';
import { KnownEffect, knownEffects, potionTable } from '../../rules/alchemy';
import { withoutPoison } from '../../rules/poisons';
import { buildCatalog, CatalogEntry } from '../../rules/catalog';
import { equipProblemWithBound } from '../../rules/bound';
import { entryOf } from '../../rules/equipment';
import { settleTwoHands, switchedText } from '../../rules/two-hands';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { JournalBackend } from '../../services/journal-backend';
import { RulesDataService } from '../../services/rules-data.service';
import {
  ChannelState,
  CombatLog,
  InitiativeTracker,
  NoInitiative,
  ReadOnlyInitiative,
  SessionChannelsFactory,
} from '../../services/session-channels';
import { Autosaver } from './autosave';
import { ActionResult, LogLine, resetDeathSaves, settle } from './logic/actions';
import { InventoryCommit, InventoryResult, longRestCharges } from './logic/armory-actions';
import { deriveSheet, SheetData, SheetState, SheetView } from './logic/derive';
import { LevelChange, LevelInput } from './logic/level-wizard';
import { inventoryPatch, inventoryWrite } from './logic/inventory-write';
import { levelWrite } from './logic/level-write';
import { gearChanged, itemsAfter, keepCurrent, sameResources } from './logic/maximums';
import { loadSheetData, needsFullCatalog, playStateOf, sheetCatalog } from './logic/sheet-data';

/** Whether the catalog includes items.json yet. */
export type CatalogState = 'base' | 'loading' | 'full' | 'error';

/**
 * 'notYours': another player's character, or (DM mode) a character that isn't in the DM's
 * campaign (any more).
 */
export type SheetStatus = 'loading' | 'ready' | 'draft' | 'missing' | 'notYours' | 'error';

/** A character with no channels open yet (before loading). */
/** What every write path answers on the DM's read-only sheet. */
export const READ_ONLY_PROBLEM = "Read-only: this is another player's character";

/** Said while a wrong maximum could be used: Constant items change them. */
export const EQUIPMENT_LOADING = 'Your equipment is still loading';

/** DM mode: whose sheet the DM is viewing, for the banner. */
export interface ViewingInfo {
  campaignId: string;
  campaignName: string;
  playerName: string;
}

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
 *
 * DM mode (`load(id, campaignId)`, the campaign's DM viewing a party member's sheet): the
 * character and the campaign are watched live, `readOnly` is true and every write path
 * refuses with READ_ONLY_PROBLEM, so nothing is ever written. Access ends (status
 * 'notYours', every listener closed) as soon as the character leaves the campaign.
 */
@Injectable()
export class SheetStore {
  private readonly backend = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);
  private readonly auth = inject(AuthService);
  private readonly channelsFactory = inject(SessionChannelsFactory);
  private readonly armory = inject(ArmoryCatalogService);
  private readonly campaigns = inject(CampaignBackend);
  private readonly journal = inject(JournalBackend);
  private readonly pendingTasks = inject(PendingTasks);

  readonly status = signal<SheetStatus>('loading');
  /** True on the DM's read-only view of a party member's sheet: nothing can be changed. */
  readonly readOnly = signal(false);
  /** DM mode: the campaign and the player, for the banner; null on the owner's sheet. */
  readonly viewing = signal<ViewingInfo | null>(null);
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
    sheetCatalog(this.catalogEntries(), this.items(), this.spellsById()),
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
  /** Why the inventory or items.json didn't load; null when nothing failed. */
  private readonly loadError = signal<string | null>(null);
  /**
   * Whether everything the character wears is known. Until then a maximum may be missing an
   * item's bonus, so actions that change equipment or current Health, magicka or fatigue are
   * refused (`equipmentProblem`); everything else works.
   */
  readonly equipmentState = computed((): 'ready' | 'loading' | 'error' => {
    if (this.inventoryState() !== 'ready') return this.inventoryState();
    const worn = this.items().filter((i) => i.equipped);
    if (this.catalogState() === 'full' || !needsFullCatalog(worn, this.catalog())) return 'ready';
    return this.catalogState() === 'error' ? 'error' : 'loading';
  });
  readonly equipmentProblem = computed((): string | null => {
    const state = this.equipmentState();
    if (state === 'ready') return null;
    if (state === 'loading') return EQUIPMENT_LOADING;
    return `Your equipment couldn't be loaded: ${this.loadError() ?? 'unknown error'}`;
  });
  /** One-off messages for the page's live region (e.g. a failed log write). */
  readonly notice = signal<string | null>(null);

  readonly log = signal<CombatLog>(NO_LOG);
  readonly initiative = signal<InitiativeTracker>(new NoInitiative());

  private readonly autosaver = new Autosaver(() => this.save(), 'Saving the character sheet');
  readonly saveState = this.autosaver.state;
  readonly saveError = this.autosaver.error;
  /** The open listeners (inventory; in DM mode also the character and the campaign). */
  private stops: (() => void)[] = [];
  /** Whether settleLoaded() has run for the loaded character. */
  private loadedSettled = false;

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
      this.stopListening();
    });
  }

  /**
   * The character joined or left a campaign (the DM's answer, or the player leaving). Only
   * the local copy changes: campaignId is written by the campaign batches, never autosaved.
   */
  setCampaign(campaignId: string | null): void {
    const before = this.character()?.campaignId ?? null;
    this.character.update((c) => (c ? { ...c, campaignId } : c));
    // The initiative order follows the campaign (joined: its encounter; left: none).
    if (before !== campaignId && !this.readOnly()) {
      this.initiative().close();
      this.initiative.set(this.channelsFactory.initiative(campaignId));
    }
  }

  private stopListening(): void {
    this.stops.forEach((stop) => stop());
    this.stops = [];
    this.log().close();
    this.initiative().close();
    this.log.set(NO_LOG);
    this.initiative.set(new NoInitiative());
  }

  /**
   * Loads the character and the rules data, then opens the inventory and log listeners.
   * With `campaignId`: the DM's read-only view of a party member (loadForDm).
   */
  async load(id: string, campaignId?: string): Promise<void> {
    this.stopListening();
    if (campaignId) return this.loadForDm(id, campaignId);
    this.readOnly.set(false);
    this.viewing.set(null);
    this.status.set('loading');
    let found;
    let data: SheetData;
    try {
      [found, data] = await Promise.all([this.backend.get(id), loadSheetData(this.rulesData)]);
    } catch (error) {
      this.status.set(
        (error as { code?: string }).code === 'permission-denied' ? 'missing' : 'error',
      );
      return;
    }
    if (!found || found.status === 'deleting') return this.status.set('missing');
    // A DM may read their party's characters; the editable sheet is for the owner only.
    if (found.ownerId !== this.auth.user()?.uid) return this.status.set('notYours');
    if (found.status === 'draft') return this.status.set('draft');

    const character = found as WithId<Character>;
    this.data.set(data);
    this.catalogEntries.set(buildCatalog(data.weapons, data.armor, null));
    this.character.set(character);
    this.state.set(playStateOf(character));
    this.loadedSettled = false;
    if (!this.view()) return this.status.set('error');

    const channels = this.channelsFactory.open(character);
    this.log.set(channels.log);
    this.initiative.set(channels.initiative);
    this.watchItems(id);
    this.status.set('ready');
  }

  private watchItems(id: string): void {
    this.inventoryState.set('loading');
    this.stops.push(
      this.backend.watchInventory(
        id,
        // A Constant item's maximums are settled by the write that equips it (gearCommit).
        (items) => {
          this.items.set(items);
          this.inventoryState.set('ready');
          this.settleLoaded();
          // An item from items.json (enchanted, clothing, potions...) needs the full catalog.
          if (needsFullCatalog(items, this.catalog())) void this.loadFullCatalog();
        },
        (error) => {
          this.loadError.set(reportWriteError('Loading the inventory', error));
          this.inventoryState.set('error');
        },
      ),
    );
  }

  /**
   * A saved current value above its maximum (the rules changed since the last save) is lowered
   * here, once per load and as soon as the equipment is known. Only in memory: the next save of
   * any kind (notes and inventory batches too) writes the lowered number.
   */
  private settleLoaded(): void {
    if (this.loadedSettled || this.readOnly() || this.equipmentState() !== 'ready') return;
    const state = this.state();
    const view = this.view();
    if (!state || !view) return;
    this.loadedSettled = true;
    this.state.set(settle(state, view));
  }

  /** Tries what failed again: the inventory, items.json. */
  retryEquipment(): void {
    const character = this.character();
    if (!character) return;
    if (this.inventoryState() === 'error') this.watchItems(character.id);
    if (this.catalogState() === 'error') void this.loadFullCatalog();
  }

  /**
   * The DM's read-only view: the campaign and the character are watched live. The sheet
   * shows only while the user is the campaign's DM and the character is an active member of
   * it; otherwise (also later: removed, left, campaign deleted, a permission error) every
   * listener closes and the status is 'notYours' ('missing' when the character is gone).
   */
  private async loadForDm(id: string, campaignId: string): Promise<void> {
    this.readOnly.set(true);
    this.status.set('loading');
    let data: SheetData;
    try {
      data = await loadSheetData(this.rulesData);
    } catch {
      return this.status.set('error');
    }
    this.data.set(data);
    this.catalogEntries.set(buildCatalog(data.weapons, data.armor, null));

    const uid = this.auth.user()?.uid;
    let campaign: WithId<Campaign> | null | undefined;
    let found: WithId<CharacterDoc> | null | undefined;
    let opened = false;
    const end = (status: SheetStatus) => {
      this.stopListening();
      this.character.set(null);
      this.state.set(null);
      this.items.set([]);
      this.viewing.set(null);
      this.status.set(status);
    };
    const fail = (error: unknown) =>
      end((error as { code?: string }).code === 'permission-denied' ? 'notYours' : 'error');
    const update = () => {
      if (campaign === undefined || found === undefined) return;
      if (found === null || found.status === 'deleting') return end('missing');
      const member = campaign?.members[found.ownerId];
      if (
        !campaign ||
        campaign.dmId !== uid ||
        campaign.status !== 'active' ||
        found.status !== 'active' ||
        found.campaignId !== campaignId ||
        member?.characterId !== id
      ) {
        return end('notYours');
      }
      const character = found as WithId<Character>;
      this.viewing.set({ campaignId, campaignName: campaign.name, playerName: member.playerName });
      this.character.set(character);
      this.state.set(playStateOf(character));
      if (opened) return;
      opened = true;
      if (!this.view()) return end('error');
      const channels = this.channelsFactory.open(character);
      // Belt and braces: the journal is read here, never written.
      this.log.set({
        entries: channels.log.entries,
        state: channels.log.state,
        append: async () => {
          throw new Error(READ_ONLY_PROBLEM);
        },
        close: () => channels.log.close(),
      });
      // The order is shown read-only (the player's view: hidden enemies stay "Enemy").
      this.initiative.set(new ReadOnlyInitiative(channels.initiative, READ_ONLY_PROBLEM));
      this.watchItems(id);
      this.status.set('ready');
    };
    this.stops.push(
      this.campaigns.watch(
        campaignId,
        (c) => {
          campaign = c;
          update();
        },
        fail,
      ),
      this.backend.watch(
        id,
        (c) => {
          found = c;
          update();
        },
        fail,
      ),
    );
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
      this.settleLoaded();
    } catch (error) {
      console.error('[armory] Loading items.json failed', error);
      const status = (error as { status?: number }).status;
      this.loadError.set(
        status
          ? `the item list failed (HTTP ${status})`
          : 'the item list didn’t download, check your connection',
      );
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
    if (this.readOnly()) return READ_ONLY_PROBLEM;
    if ('problem' in result) return result.problem;
    const character = this.character();
    const data = this.data();
    if (!character || !data) return 'The sheet is still loading';
    const before = this.state()!;
    const items = this.items();
    const gear = gearChanged(
      { items, effects: before.effects },
      { items, effects: result.state.effects },
    );
    const unknown = this.equipmentProblem();
    if (unknown && (gear || !sameResources(before.resources, result.state.resources)))
      return unknown;

    let next = result.state;
    let line = result.log;
    if (!unknown) {
      const grip = this.settleGrip(next.effects, items);
      next = { ...next, effects: grip.effects };
      line = { ...line, text: line.text + switchedText(grip.switched) };
    }
    // With equipment still unknown the maximums may be too low: leave the current values.
    if (!unknown) {
      const derive = (s: SheetState) => deriveSheet(character, s, items, data, this.catalog());
      const view = derive(next);
      // Casting or ending a bound spell sets Constant items aside, or puts them back.
      const kept = gear
        ? keepCurrent(
            next,
            derive({ ...next, effects: before.effects }),
            view,
            line.kind === 'rest',
          )
        : null;
      if (kept) {
        next = { ...next, resources: kept.resources };
        line = { ...line, text: `${line.text}; ${kept.text}` };
      }
      next = settle(next, view);
    }
    const { state, log } = resetDeathSaves(next, line);
    this.state.set(state);
    this.autosaver.touch();
    void this.writeLog(log);
    return null;
  }

  /** Notes are saved like the rest, but not logged. */
  setNotes(notes: string): void {
    const state = this.state();
    if (this.readOnly() || !state || state.notes === notes) return;
    this.state.set({ ...state, notes });
    this.autosaver.touch();
  }

  /** Adds a line to the journal (rolls, rests, items...). */
  async writeLog(line: LogLine): Promise<void> {
    const character = this.character();
    const uid = this.auth.user()?.uid;
    if (this.readOnly() || !character || !uid) return;
    try {
      await this.log().append({
        ...line,
        text: line.text.slice(0, LOG_TEXT_MAX),
        detail: line.detail?.slice(0, LOG_DETAIL_MAX) ?? null,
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

  /** Why the item can't be equipped now (bound items count), or null. */
  equipProblem(item: WithId<InventoryItem>): string | null {
    return equipProblemWithBound(
      this.items(),
      item,
      this.state()?.effects ?? [],
      this.catalog(),
      this.view()?.proficiencies,
    );
  }

  /** Versatile weapons go back to one hand when they are unequipped or the hand is needed. */
  private settleGrip(effects: PlayEffect[], items: readonly WithId<InventoryItem>[]) {
    return settleTwoHands(effects, items, this.catalog(), this.view()?.proficiencies);
  }

  /**
   * The action with the current values settled, when it changes what is in use: a Constant
   * item put on never heals, one taken off lowers them to the new maximum. The same batch
   * writes both. Actions that don't touch the equipment come back as they are.
   */
  private gearCommit(state: SheetState, action: InventoryCommit): InventoryResult {
    const character = this.character()!;
    let commit = action;
    const effects = { ...state, ...inventoryPatch(action) }.effects;
    if (!this.equipmentProblem()) {
      const grip = this.settleGrip(effects, itemsAfter(this.items(), action));
      if (grip.effects !== effects) {
        const text = action.log.text + switchedText(grip.switched);
        commit = { ...action, effects: grip.effects, log: { ...action.log, text } };
      }
    }
    const next = { ...state, ...inventoryPatch(commit) };
    const before = { items: this.items(), effects: state.effects };
    const after = { items: itemsAfter(this.items(), commit), effects: next.effects };
    const gear = gearChanged(before, after);
    const unknown = this.equipmentProblem();
    if (unknown && (gear || !sameResources(state.resources, next.resources))) {
      return { problem: unknown };
    }
    if (!gear) return { commit };
    const derive = (x: typeof before) =>
      deriveSheet(
        character,
        { ...next, effects: x.effects },
        x.items,
        this.data()!,
        this.catalog(),
      );
    const kept = keepCurrent(next, derive(before), derive(after));
    if (!kept) return { commit };
    const log = { ...commit.log, text: `${commit.log.text}; ${kept.text}` };
    return { commit: { ...commit, resources: kept.resources, log } };
  }

  /** Equips or unequips an item (logged only when it wipes a poison or changes a maximum). */
  async setEquipped(item: WithId<InventoryItem>, equipped: boolean): Promise<string | null> {
    if (this.readOnly()) return READ_ONLY_PROBLEM;
    const character = this.character();
    if (!character) return null;
    const unknown = this.equipmentProblem();
    if (unknown) return unknown;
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
    const name = entryOf(item, this.catalog())?.name ?? 'an item';
    const commit: InventoryCommit = {
      update: [{ id: item.id, change: { equipped } }],
      log: {
        kind: 'item',
        text: `${character.name} ${equipped ? 'equipped' : 'unequipped'} ${name}`,
        detail: null,
        flag: null,
      },
    };
    const settled = this.gearCommit(this.state()!, commit);
    if ('problem' in settled) return settled.problem;
    // A maximum changes: the item and the current values in one batch.
    if (settled.commit !== commit) return this.commitInventory({ commit });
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
    if (this.readOnly()) return READ_ONLY_PROBLEM;
    if ('problem' in result) return result.problem;
    const character = this.character();
    const uid = this.auth.user()?.uid;
    const state = this.state();
    if (!character || !uid || !state) return 'The sheet is still loading';
    let settled = this.gearCommit(state, result.commit);
    if ('problem' in settled) return settled.problem;
    if (Object.keys(inventoryPatch(settled.commit)).length) {
      await withTimeout(this.autosaver.flush()).catch(() => undefined);
      // The player may have taken damage meanwhile.
      settled = this.gearCommit(this.state()!, result.commit);
      if ('problem' in settled) return settled.problem;
    }
    const { commit } = settled;
    const patch = inventoryPatch(commit);
    const { batch, log } = inventoryWrite(character, this.state()!, commit, uid);
    const playState = batch.playState;
    if (playState) this.state.set(playState);
    try {
      await withTimeout(this.backend.commitInventory(character.id, batch, log));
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
    if (this.readOnly()) return READ_ONLY_PROBLEM;
    const character = this.character();
    const uid = this.auth.user()?.uid;
    if (!character || !uid || !this.state()) return 'The sheet is still loading';
    // Levels raise and lower the current values with the maximums.
    const unknown = this.equipmentProblem();
    if (unknown) return unknown;
    // Pending sheet changes go first, so the batch carries the latest play state.
    await withTimeout(this.autosaver.flush()).catch(() => undefined);
    const stateBefore = this.state()!;
    const { save, log } = levelWrite(character, stateBefore, change, uid);
    this.character.set({
      ...character,
      level: change.level,
      levelHistory: change.levelHistory,
      rememberedLevels: change.rememberedLevels,
    });
    this.state.set(save.playState);
    try {
      await withTimeout(this.backend.saveLevel(character.id, save, log));
      if (change.level > character.level) this.postLevel(character, change.level);
      return null;
    } catch (error) {
      this.character.set(character);
      const { resources, deathSaves } = stateBefore;
      this.state.set({ ...this.state()!, resources, deathSaves });
      return `Couldn't change the level: ${reportWriteError('Changing the level', error)}`;
    }
  }

  /**
   * Tells the party Journal about the new level. The level is already saved, so nobody waits
   * for this and a failure changes nothing (posted before, offline, left the campaign).
   */
  private postLevel(character: WithId<Character>, level: number): void {
    if (!character.campaignId) return;
    this.journal
      .levelReached(character.campaignId, character, level)
      .catch((error) => console.warn("The party Journal didn't get the new level", error));
  }

  /** After a long rest: enchanted items regain 1 use, or 2 when proficient in Enchant. */
  async longRestCharges(): Promise<string | null> {
    if (this.readOnly()) return READ_ONLY_PROBLEM;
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
    if (this.readOnly() || !character || !state) return;
    await this.backend.savePlayState(character.id, state);
  }
}
