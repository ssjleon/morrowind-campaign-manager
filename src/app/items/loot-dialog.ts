import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { LootEntry, lootIndex, readLoot } from '../campaigns/loot';
import { GiftItem } from '../campaigns/offers';
import { AuthService } from '../core/auth.service';
import { CatalogEntry } from '../rules/catalog';
import { CustomItemDialogService } from './custom-item-dialog';
import { CustomItemList } from './custom-item-list';
import { GiftPlayer, GiveDialogService, GiveOptions } from './give-dialog';
import { ItemDataService } from './item-data.service';

export interface LootDialogData {
  campaignId: string;
  party: readonly GiftPlayer[];
  /** The enemy as the DM sees it. */
  enemy: string;
  /** The Bestiary's loot line, or null when it lists none. */
  loot: string | null;
}

/**
 * "Give loot": an enemy's loot line from the Bestiary, entry by entry (campaigns/loot.ts).
 * Exact Armory names are offered directly; other item names open the custom item form or the
 * Armory search, with the name filled in and nothing guessed; gold and unclear text are text.
 */
@Component({
  selector: 'app-loot-dialog',
  providers: [CustomItemList],
  template: `
    <div class="dialog">
      <h2 id="loot-title">Loot of {{ options.enemy }}</h2>
      @if (!options.loot) {
        <p>The Bestiary lists no loot for it.</p>
        <button type="button" class="button" (click)="give({})">Give an item…</button>
      } @else if (entries(); as list) {
        <p class="hint">The Bestiary says: {{ options.loot }}</p>
        <ul class="items">
          @for (e of list; track $index) {
            <li>
              @switch (e.kind) {
                @case ('item') {
                  <div class="line">
                    <strong>{{ e.text }}</strong>
                    <button type="button" class="small" (click)="offer(e, e.entries[0])">
                      Give<span class="visually-hidden"> {{ e.entries[0].name }}</span>
                    </button>
                  </div>
                }
                @case ('set') {
                  <strong>{{ e.text }}</strong>
                  <p class="hint">The pieces of this set; each is offered on its own.</p>
                  <div class="line">
                    @for (piece of e.entries; track piece.id) {
                      <button type="button" class="small" (click)="offer(e, piece)">
                        {{ piece.name }}
                      </button>
                    }
                  </div>
                }
                @case ('form') {
                  <strong>{{ e.text }}</strong>
                  <p class="hint">The Armory has no item with exactly this name.</p>
                  <div class="line">
                    <button type="button" class="small" (click)="create(e)">
                      Create custom item<span class="visually-hidden">: {{ e.name }}</span>
                    </button>
                    <button
                      type="button"
                      class="small"
                      (click)="give({ search: e.search, quantity: countOf(e), amount: amount(e) })"
                    >
                      Search the Armory<span class="visually-hidden"> for {{ e.search }}</span>
                    </button>
                  </div>
                }
                @case ('gold') {
                  <strong>{{ e.text }}</strong>
                  <p class="hint">Gold: tell the player, who keeps their own gold.</p>
                }
                @default {
                  <strong>{{ e.text }}</strong>
                }
              }
            </li>
          }
        </ul>
        <button type="button" class="button" (click)="give({})">Give something else…</button>
      } @else if (itemData.state() === 'error') {
        <p class="problems" role="alert">Couldn't load the item data.</p>
        <button type="button" class="button" (click)="itemData.load()">Try again</button>
      } @else {
        <p role="status">Loading the Armory…</p>
      }
      @if (!options.party.length) {
        <p class="problems">No characters in the campaign to give it to yet.</p>
      }
      <p class="hint" role="status">{{ status() }}</p>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close()">Close</button>
      </div>
    </div>
  `,
  styleUrl: './item-dialog.scss',
})
export class LootDialog {
  protected readonly options = inject<LootDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  private readonly giveDialog = inject(GiveDialogService);
  private readonly customDialog = inject(CustomItemDialogService);
  private readonly list = inject(CustomItemList);
  protected readonly itemData = inject(ItemDataService);
  protected readonly status = signal('');

  protected readonly entries = computed<LootEntry[] | null>(() => {
    const data = this.itemData.data();
    return data && this.options.loot ? readLoot(this.options.loot, lootIndex(data.entries)) : null;
  });

  constructor() {
    void this.itemData.load();
    const uid = inject(AuthService).user()?.uid;
    if (uid) this.list.open(uid);
  }

  /** null for a rolled count ("2d10"): the DM types the number. */
  protected countOf(e: LootEntry): number | null {
    return e.countText ? null : e.count;
  }

  protected amount(e: LootEntry): string | undefined {
    return e.countText ?? undefined;
  }

  protected offer(e: LootEntry, entry: CatalogEntry): Promise<void> {
    return this.offerGift(e, { entry, custom: null });
  }

  private offerGift(e: LootEntry, gift: GiftItem): Promise<void> {
    return this.give({ gift, quantity: this.countOf(e), amount: this.amount(e) });
  }

  protected async give(options: Partial<GiveOptions>): Promise<void> {
    const { campaignId, party } = this.options;
    const done = await this.giveDialog.give({ campaignId, party, ...options });
    if (done) this.status.set(done);
  }

  /** The form with the name filled in; an ordinary item unless the DM ticks Quest item. */
  protected async create(e: LootEntry): Promise<void> {
    const item = await this.customDialog.edit({
      title: 'New custom item',
      initial: null,
      name: e.name,
      questItem: false,
      save: (i) => this.list.save(null, i),
    });
    const entry = item && this.itemData.entryOf(item, 'new');
    if (item && entry) await this.offerGift(e, { entry, custom: item });
  }
}

@Injectable({ providedIn: 'root' })
export class LootDialogService {
  private readonly dialog = inject(Dialog);

  open(data: LootDialogData): void {
    this.dialog.open(LootDialog, {
      data,
      ariaLabelledBy: 'loot-title',
      backdropClass: 'app-dialog-backdrop',
    });
  }
}
