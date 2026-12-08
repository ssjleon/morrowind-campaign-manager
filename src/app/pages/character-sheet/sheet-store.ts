import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { Character, InventoryItem, WithId } from '../../models';
import { equipProblem } from '../../rules/equipment';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import {
  ChannelState,
  CombatLog,
  InitiativeTracker,
  NoInitiative,
  SessionChannelsFactory,
} from '../../services/session-channels';
import { Autosaver } from './autosave';
import { ActionResult, LogLine, settle } from './logic/actions';
import { deriveSheet, equipmentData, SheetData, SheetState, SheetView } from './logic/derive';
import { itemName } from './logic/items';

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
 * inventory, the rules data and the derived numbers (`view`), plus the combat log and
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

  readonly status = signal<SheetStatus>('loading');
  readonly character = signal<WithId<Character> | null>(null);
  readonly data = signal<SheetData | null>(null);
  readonly state = signal<SheetState | null>(null);
  readonly items = signal<WithId<InventoryItem>[]>([]);
  readonly inventoryState = signal<ChannelState>('loading');
  /** One-off messages for the page's live region (e.g. a failed log write). */
  readonly notice = signal<string | null>(null);

  readonly log = signal<CombatLog>(NO_LOG);
  readonly initiative = signal<InitiativeTracker>(new NoInitiative());

  private readonly autosaver = new Autosaver(() => this.save());
  readonly saveState = this.autosaver.state;
  private stopInventory: (() => void) | null = null;

  /** Every number on the sheet; null until loaded, or if the rules data doesn't match. */
  readonly view = computed<SheetView | null>(() => {
    const character = this.character();
    const state = this.state();
    const data = this.data();
    if (!character || !state || !data) return null;
    try {
      return deriveSheet(character, state, this.items(), data);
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
    const { resources, gold, knownSpells, attributeDamage, effects, powerUses, notes } = character;
    this.data.set(data);
    this.character.set(character);
    this.state.set({ resources, gold, knownSpells, attributeDamage, effects, powerUses, notes });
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
      birthsigns: files.birthsigns.birthsigns,
    }));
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
    const view = deriveSheet(character, next, this.items(), data);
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

  /** Adds a line to the combat log (rolls, rests, items...). */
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
    } catch {
      this.notice.set("Couldn't write to the combat log. Check your connection.");
    }
  }

  /** Why the item can't be equipped now, or null. */
  equipProblem(item: WithId<InventoryItem>): string | null {
    const data = this.data();
    if (!data) return null;
    return equipProblem(this.items(), item, equipmentData(data));
  }

  /** Equips or unequips an item (saved straight away, not logged). */
  async setEquipped(item: WithId<InventoryItem>, equipped: boolean): Promise<string | null> {
    const character = this.character();
    if (!character) return null;
    if (equipped) {
      const problem = this.equipProblem(item);
      if (problem) return problem;
    }
    try {
      await this.backend.setEquipped(character.id, item.id, equipped);
      return null;
    } catch {
      return "Couldn't change your equipment. Check your connection and try again.";
    }
  }

  /** Drops `count` of an item (all of it when it's the whole stack), logged. */
  async drop(item: WithId<InventoryItem>, count: number): Promise<string | null> {
    const character = this.character();
    const data = this.data();
    if (!character || !data) return null;
    const quantity = 'quantity' in item ? item.quantity : 1;
    if (!Number.isInteger(count) || count < 1 || count > quantity) {
      return `Drop between 1 and ${quantity}`;
    }
    try {
      await this.backend.dropItem(character.id, item.id, quantity - count);
    } catch {
      return "Couldn't drop the item. Check your connection and try again.";
    }
    const name = itemName(item, equipmentData(data));
    void this.writeLog({
      kind: 'item',
      text: count > 1 ? `Dropped ${count} × ${name}` : `Dropped ${name}`,
      detail: null,
      flag: null,
    });
    return null;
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
