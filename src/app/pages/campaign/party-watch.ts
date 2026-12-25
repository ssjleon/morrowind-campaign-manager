import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { CampaignMember, Character, CharacterDoc, InventoryItem, WithId } from '../../models';
import { CreatureView, creatureViews } from '../../campaigns/creatures';
import { BestiaryService } from '../../encounters/bestiary.service';
import { buildCatalog, CatalogEntry } from '../../rules/catalog';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { deriveSheet, SheetData, SheetState, SheetView } from '../character-sheet/logic/derive';
import {
  loadSheetData,
  needsFullCatalog,
  playStateOf,
  sheetCatalog,
} from '../character-sheet/logic/sheet-data';
import type { GiftPlayer } from '../../items/give-dialog';
import { partyCard, PartyCardModel } from './party-card-model';

/** A party member as the campaign page shows it. */
export interface PartyEntry {
  playerId: string;
  playerName: string;
  characterId: string;
  /** 'loading', 'error' (unreadable: e.g. just removed), 'inactive' (deleted or a draft), or the card. */
  card: PartyCardModel | 'loading' | 'error' | 'inactive';
}

const NO_ITEMS = "Their equipment couldn't be loaded: these numbers are without it.";

/** The members something can be offered to: their character is loaded and active. */
export function giftParty(party: readonly PartyEntry[]): GiftPlayer[] {
  return party.flatMap(({ playerId, characterId, card }) =>
    typeof card === 'object' ? [{ playerId, characterId, name: card.name }] : [],
  );
}

/** Waits before reading a member's character again after the rules refused it. */
export const RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000];

/** `incomplete`: worked out without their items. */
interface MemberSheet {
  character: WithId<Character>;
  view: SheetView;
  state: SheetState;
  incomplete: boolean;
}

type DocState = WithId<CharacterDoc> | null | 'loading' | 'error';

/**
 * The DM's live view of the party (provided by the campaign page): for each member, the
 * character document and its inventory are watched (onSnapshot), and each card is built with
 * the sheet's own deriveSheet, so the numbers are exactly the sheet's. Listeners start and
 * stop as members come and go (`follow`), and all stop when the page closes.
 */
@Injectable()
export class PartyWatch {
  private readonly backend = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);
  private readonly armory = inject(ArmoryCatalogService);
  private readonly bestiary = inject(BestiaryService);

  private readonly members = signal<[string, CampaignMember][]>([]);
  private readonly docs = signal<ReadonlyMap<string, DocState>>(new Map());
  private readonly items = signal<ReadonlyMap<string, WithId<InventoryItem>[] | 'error'>>(
    new Map(),
  );
  private readonly data = signal<SheetData | null>(null);
  readonly dataError = signal(false);
  private readonly entries = signal<CatalogEntry[]>([]);
  private readonly catalog = signal<'base' | 'loading' | 'full' | 'error'>('base');
  private readonly spellsById = computed(
    () => new Map((this.data()?.spells.spells ?? []).map((s) => [s.id, s])),
  );
  /** Stop functions by character id. */
  private readonly watched = new Map<string, () => void>();
  private dataStarted = false;

  readonly party = computed<PartyEntry[]>(() => {
    const docs = this.docs();
    const data = this.data();
    return this.members()
      .map(([playerId, m]) => ({
        playerId,
        playerName: m.playerName,
        characterId: m.characterId,
        card: this.cardOf(m, docs.get(m.characterId), data),
      }))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.watched.forEach((stop) => stop());
      this.watched.clear();
    });
  }

  /** Follows the campaign's members: new ones are watched, departed ones let go. */
  follow(members: Record<string, CampaignMember>): void {
    this.members.set(Object.entries(members));
    if (!this.dataStarted && Object.keys(members).length) this.loadData();
    const wanted = new Set(Object.values(members).map((m) => m.characterId));
    for (const [id, stop] of [...this.watched]) {
      if (wanted.has(id)) continue;
      stop();
      this.watched.delete(id);
      this.docs.update((map) => without(map, id));
      this.items.update((map) => without(map, id));
    }
    for (const id of wanted) {
      if (!this.watched.has(id)) this.watch(id);
    }
  }

  /** A refused read ends its listener: while still a member, both start again a few times. */
  private watch(id: string, attempt = 0): void {
    this.docs.update((map) => new Map(map).set(id, 'loading'));
    const setDoc = (doc: DocState) => this.docs.update((map) => new Map(map).set(id, doc));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const failed = (error: unknown, giveUp: () => void) => {
      if (timer) return;
      const refused = (error as { code?: string } | null)?.code === 'permission-denied';
      if (!refused || attempt >= RETRY_DELAYS_MS.length) return giveUp();
      setDoc('loading');
      timer = setTimeout(() => {
        this.watched.get(id)?.();
        this.watch(id, attempt + 1);
      }, RETRY_DELAYS_MS[attempt]);
    };
    const stopDoc = this.backend.watch(id, setDoc, (e) => failed(e, () => setDoc('error')));
    const stopItems = this.backend.watchInventory(
      id,
      (list) => {
        this.items.update((map) => new Map(map).set(id, list));
        if (needsFullCatalog(list, sheetCatalog(this.entries(), [], new Map()))) {
          void this.loadFullCatalog();
        }
      },
      // Unreadable inventory: the card still shows, without the items, and says so.
      (e) => failed(e, () => this.items.update((map) => new Map(map).set(id, 'error'))),
    );
    this.watched.set(id, () => {
      clearTimeout(timer);
      stopDoc();
      stopItems();
    });
  }

  private loadData(): void {
    this.dataStarted = true;
    loadSheetData(this.rulesData).then(
      (data) => {
        if (!this.entries().length) this.entries.set(buildCatalog(data.weapons, data.armor, null));
        this.data.set(data);
      },
      () => this.dataError.set(true),
    );
  }

  /** items.json, once an inventory holds an item that isn't a plain weapon or armor. */
  private async loadFullCatalog(): Promise<void> {
    if (this.catalog() === 'loading' || this.catalog() === 'full') return;
    this.catalog.set('loading');
    try {
      this.entries.set(await this.armory.load());
      this.catalog.set('full');
    } catch (error) {
      console.error('[party] Loading items.json failed', error);
      this.catalog.set('error');
    }
  }

  /**
   * The summon or companion behind an initiative entry ("<characterId>~<effect id>"), with its
   * owner's numbers; null when it is gone or its character can't be read.
   */
  creature(entryId: string): CreatureView | null {
    const [characterId, effectId] = entryId.split('~');
    const member = this.members().find(([, m]) => m.characterId === characterId)?.[1];
    if (!member) return null;
    const found = this.sheetOf(member, this.docs().get(characterId), this.data());
    if (typeof found === 'string') return null;
    const views = creatureViews(found.state.effects, found.view.creatureOwner, (key) =>
      this.bestiary.block(key),
    );
    return views.find((v) => v.effect.id === effectId) ?? null;
  }

  private cardOf(
    member: CampaignMember,
    doc: DocState | undefined,
    data: SheetData | null,
  ): PartyEntry['card'] {
    const found = this.sheetOf(member, doc, data);
    if (typeof found === 'string') return found;
    const { character, view, state, incomplete } = found;
    const card = partyCard(character, view, state, member.playerName);
    return incomplete ? { ...card, note: NO_ITEMS } : card;
  }

  /** A member's sheet, or why there is none. */
  private sheetOf(
    member: CampaignMember,
    doc: DocState | undefined,
    data: SheetData | null,
  ): MemberSheet | 'loading' | 'error' | 'inactive' {
    if (doc === undefined || doc === 'loading') return 'loading';
    if (doc === 'error') return 'error';
    if (!doc || doc.status !== 'active') return 'inactive';
    if (!data) return 'loading';
    const character = doc as WithId<Character>;
    const found = this.items().get(member.characterId);
    // Constant items change the numbers: wait for them.
    if (!found) return 'loading';
    const items = found === 'error' ? [] : found;
    const catalog = sheetCatalog(this.entries(), items, this.spellsById());
    const missing =
      this.catalog() !== 'full' &&
      needsFullCatalog(
        items.filter((i) => i.equipped),
        catalog,
      );
    if (missing && this.catalog() !== 'error') return 'loading';
    const state = playStateOf(character);
    try {
      const view = deriveSheet(character, state, items, data, catalog);
      return { character, view, state, incomplete: missing || found === 'error' };
    } catch {
      return 'error';
    }
  }
}

function without<T>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> {
  const next = new Map(map);
  next.delete(key);
  return next;
}

function nameOf(entry: PartyEntry): string {
  return typeof entry.card === 'object' ? entry.card.name : entry.playerName;
}
