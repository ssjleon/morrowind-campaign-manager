import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  GiftItem,
  giftProblem,
  maxGift,
  newOffers,
  offeredItem,
  offerName,
} from '../campaigns/offers';
import { AuthService } from '../core/auth.service';
import { reportWriteError, withTimeout } from '../core/firestore-errors';
import { OFFER_MESSAGE_MAX } from '../models';
import { CatalogEntry } from '../rules/catalog';
import { OfferBackend } from '../services/offer-backend';
import { ArmoryBrowser } from './armory-browser';
import { CustomItemDialogService } from './custom-item-dialog';
import { CustomItemList } from './custom-item-list';
import { ItemDataService } from './item-data.service';
import { ItemDetails } from './item-details';
import { NumberField } from './number-field';
import { SelectField } from './select-field';

/** A party member something can be offered to. */
export interface GiftPlayer {
  playerId: string;
  characterId: string;
  /** The character's name. */
  name: string;
}

export interface GiveOptions {
  campaignId: string;
  party: readonly GiftPlayer[];
  /** The player the dialog was opened from. */
  to?: string;
  /** Already picked (loot): the dialog starts at who and how many. */
  gift?: GiftItem;
  /** null: the DM types it (`amount` says what the book gives, "2d10"). */
  quantity?: number | null;
  amount?: string;
  /** Starts the Armory search with this name. */
  search?: string;
}

/**
 * Giving an item: pick it (the Armory, the DM's own items, or a new custom one), then who
 * gets it, how many and a message. It writes an offer, never an inventory: nothing reaches
 * the character until the player accepts. Open it through GiveDialogService.
 */
@Component({
  selector: 'app-give-dialog',
  imports: [ArmoryBrowser, ItemDetails, NumberField, SelectField],
  providers: [CustomItemList],
  template: `
    <div class="dialog">
      @if (gift(); as g) {
        <h2 id="give-title">Offer {{ g.entry.name }}</h2>
        <app-item-details
          [entry]="g.entry"
          [custom]="g.custom"
          [spells]="data()?.spells ?? []"
          [showPrice]="true"
        />
        <form novalidate (submit)="$event.preventDefault(); offer()">
          <div class="grid">
            <app-select-field
              label="Give to"
              none="Pick a character"
              [value]="to()"
              [choices]="players"
              (valueChange)="to.set($event)"
            />
            <app-number-field
              label="Quantity"
              [min]="1"
              [max]="max()"
              [hint]="quantityHint()"
              [value]="quantity()"
              (valueChange)="quantity.set($event ?? NaN)"
            />
          </div>
          <label>
            Message to the player (optional)
            <textarea
              rows="2"
              [attr.maxlength]="messageMax"
              [value]="message()"
              (input)="message.set($any($event.target).value)"
            ></textarea>
          </label>
          <label class="tick">
            <input
              type="checkbox"
              [checked]="quiet()"
              (change)="quiet.set($any($event.target).checked)"
            />
            Don't announce this in the party Journal
          </label>
          <p class="hint">
            It goes into the character's inventory only when the player accepts it on their sheet.
          </p>
          @if (problem(); as p) {
            <p class="problems" role="alert">{{ p }}</p>
          }
          <div class="actions">
            @if (!options.gift) {
              <button type="button" class="button" (click)="gift.set(null)">
                Pick another item
              </button>
            }
            <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
            <button type="submit" class="button-primary" [disabled]="busy()">
              {{ busy() ? 'Offering…' : 'Offer' }}
            </button>
          </div>
        </form>
      } @else {
        <h2 id="give-title">Give an item{{ toName() ? ' to ' + toName() : '' }}</h2>
        <div class="line" role="group" aria-label="Where the item comes from">
          <button
            type="button"
            class="button"
            [attr.aria-pressed]="source() === 'armory'"
            (click)="source.set('armory')"
          >
            Armory
          </button>
          <button
            type="button"
            class="button"
            [attr.aria-pressed]="source() === 'mine'"
            (click)="source.set('mine')"
          >
            My items ({{ list.items().length }})
          </button>
          <button type="button" class="button" [disabled]="!data()" (click)="createCustom()">
            New custom item
          </button>
        </div>
        @if (data(); as d) {
          @if (source() === 'mine' && list.state() !== 'ready') {
            <p class="hint" role="status">
              {{ list.state() === 'error' ? "Couldn't load your items." : 'Loading your items…' }}
            </p>
          } @else {
            @for (s of [source()]; track s) {
              <app-armory-browser
                [entries]="s === 'mine' ? mine() : d.entries"
                [search]="s === 'mine' ? '' : (options.search ?? '')"
                [effectNote]="'Every effect is searched'"
                [empty]="
                  s === 'mine' && !mine().length
                    ? 'No custom items yet: create one with New custom item.'
                    : 'No items match. Try fewer filters.'
                "
              >
                <ng-template let-e>
                  <app-item-details [entry]="e" [custom]="customOf(e)" [spells]="d.spells" />
                  <button type="button" class="small" (click)="pick(e)">
                    Give this<span class="visually-hidden">: {{ e.name }}</span>
                  </button>
                </ng-template>
              </app-armory-browser>
            }
          }
        } @else if (itemData.state() === 'error') {
          <p class="problems" role="alert">Couldn't load the item data.</p>
          <button type="button" class="button" (click)="itemData.load()">Try again</button>
        } @else {
          <p role="status">Loading the Armory…</p>
        }
        <div class="actions">
          <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        </div>
      }
    </div>
  `,
  styleUrl: './item-dialog.scss',
  styles: `
    @use 'tokens' as *;
    .line {
      margin-bottom: $space-3;
    }
    .tick {
      display: flex;
      align-items: center;
      gap: $space-2;
      min-height: $touch-target;
    }
    [aria-pressed='true'] {
      border-color: $color-brass-light;
      color: $color-heading;
      background: $color-highlight;
    }
  `,
})
export class GiveDialog {
  protected readonly options = inject<GiveOptions>(DIALOG_DATA);
  /** Closes with what was offered ("Offered 3× Wolf Pelt to Manami"), or null. */
  protected readonly ref = inject<DialogRef<string | null>>(DialogRef);
  private readonly offers = inject(OfferBackend);
  private readonly customDialog = inject(CustomItemDialogService);
  protected readonly itemData = inject(ItemDataService);
  protected readonly list = inject(CustomItemList);
  protected readonly data = this.itemData.data;
  protected readonly NaN = NaN;
  protected readonly messageMax = OFFER_MESSAGE_MAX;

  protected readonly source = signal<'armory' | 'mine'>('armory');
  protected readonly gift = signal<GiftItem | null>(this.options.gift ?? null);
  protected readonly to = signal(this.options.to ?? this.onlyPlayer());
  protected readonly quantity = signal(
    this.options.quantity === null ? NaN : (this.options.quantity ?? 1),
  );
  protected readonly message = signal('');
  protected readonly quiet = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);

  protected readonly players = this.options.party.map((p) => ({
    value: p.playerId,
    label: p.name,
  }));
  protected readonly toName = computed(
    () => this.options.party.find((p) => p.playerId === this.to())?.name,
  );
  protected readonly max = computed(() => (this.gift() ? maxGift(this.gift()!.entry) : 1));
  protected readonly quantityHint = computed(() => {
    const book = this.options.amount ? `The Bestiary says ${this.options.amount}. ` : '';
    const one = this.gift()?.entry.stackable ? '' : 'Each piece is offered on its own. ';
    return `${book}${one}At most ${this.max()}.`;
  });
  /** The library as Armory-like entries, under their document ids. */
  protected readonly mine = computed(() =>
    this.list.items().flatMap(({ id, item }) => this.itemData.entryOf(item, id) ?? []),
  );

  constructor() {
    void this.itemData.load();
    const uid = inject(AuthService).user()?.uid;
    if (uid) this.list.open(uid);
  }

  private onlyPlayer(): string {
    return this.options.party.length === 1 ? this.options.party[0].playerId : '';
  }

  protected customOf(entry: CatalogEntry) {
    if (this.source() !== 'mine') return null;
    return this.list.items().find((i) => i.id === entry.id)?.item ?? null;
  }

  protected pick(entry: CatalogEntry): void {
    this.gift.set({ entry, custom: this.customOf(entry) });
    this.problem.set(null);
  }

  protected async createCustom(): Promise<void> {
    const item = await this.customDialog.edit({
      title: 'New custom item',
      initial: null,
      save: (i) => this.list.save(null, i),
    });
    const entry = item && this.itemData.entryOf(item, 'new');
    if (item && entry) this.gift.set({ entry, custom: item });
  }

  protected async offer(): Promise<void> {
    const gift = this.gift();
    if (!gift || this.busy()) return;
    const player = this.options.party.find((p) => p.playerId === this.to());
    const problem = player
      ? giftProblem(gift.entry, this.quantity(), this.message())
      : 'Pick who gets it';
    this.problem.set(problem);
    if (problem || !player) return;
    this.busy.set(true);
    const quantity = this.quantity();
    try {
      await withTimeout(
        this.offers.create(
          this.options.campaignId,
          newOffers({
            gift,
            quantity,
            message: this.message(),
            quiet: this.quiet(),
            playerId: player.playerId,
            member: player,
            characterName: player.name,
          }),
        ),
      );
      this.ref.close(
        `Offered ${offerName({ item: offeredItem(gift), quantity })} to ${player.name}.`,
      );
    } catch (error) {
      this.problem.set(`Couldn't offer it: ${reportWriteError('Offering an item', error)}`);
    } finally {
      this.busy.set(false);
    }
  }
}

/** Opens the Give dialog; resolves what was offered, or null when cancelled. */
@Injectable({ providedIn: 'root' })
export class GiveDialogService {
  private readonly dialog = inject(Dialog);

  async give(options: GiveOptions): Promise<string | null> {
    const ref = this.dialog.open<string | null>(GiveDialog, {
      data: options,
      ariaLabelledBy: 'give-title',
      backdropClass: 'app-dialog-backdrop',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
