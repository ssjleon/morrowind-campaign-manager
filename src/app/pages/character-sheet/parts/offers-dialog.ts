import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable } from '@angular/core';
import { offerName } from '../../../campaigns/offers';
import { ItemDataService } from '../../../items/item-data.service';
import { ItemDetails } from '../../../items/item-details';
import { KnownEffect } from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import { customItemEntry } from '../../../rules/custom-items';
import { CharacterOffers } from '../character-offers';

export interface OffersDialogData {
  offers: CharacterOffers;
  /** An ingredient's effects as this character knows them. */
  known: (entry: CatalogEntry) => KnownEffect[];
}

/** The DM's offers with every detail of the item, each to accept or decline. */
@Component({
  selector: 'app-offers-dialog',
  imports: [ItemDetails],
  template: `
    <div class="dialog">
      <h2 id="offers-title">Offers from the DM</h2>
      <p class="hint">An item goes into your inventory only when you accept it.</p>
      @if (rows().length) {
        <ul class="items">
          @for (r of rows(); track r.offer.id) {
            <li>
              <h3>{{ nameOf(r.offer) }}</h3>
              @if (r.offer.message) {
                <p class="message">“{{ r.offer.message }}”</p>
              }
              @if (r.offer.quiet) {
                <p class="hint">The party Journal won't mention this one.</p>
              }
              @if (r.entry; as e) {
                <app-item-details
                  [entry]="e"
                  [custom]="r.offer.item.custom"
                  [known]="e.ingredientEffects ? data.known(e) : null"
                  [spells]="itemData.data()?.spells ?? []"
                  [showPrice]="true"
                />
              } @else if (itemData.state() === 'loading') {
                <p class="hint">Loading the details…</p>
              } @else {
                <p class="hint">Couldn't load the item's details.</p>
              }
              <div class="line">
                <button
                  type="button"
                  class="button-primary"
                  [disabled]="!!data.offers.busy()"
                  (click)="data.offers.accept(r.offer)"
                >
                  {{ data.offers.busy() === r.offer.id ? 'Saving…' : 'Accept'
                  }}<span class="visually-hidden"> {{ nameOf(r.offer) }}</span>
                </button>
                <button
                  type="button"
                  class="button"
                  [disabled]="!!data.offers.busy()"
                  (click)="data.offers.decline(r.offer)"
                >
                  Decline<span class="visually-hidden"> {{ nameOf(r.offer) }}</span>
                </button>
              </div>
            </li>
          }
        </ul>
      } @else {
        <p>No offers waiting.</p>
      }
      <p class="hint" role="status">{{ data.offers.status() }}</p>
      @if (data.offers.error(); as e) {
        <p class="problems" role="alert">{{ e }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close()">Close</button>
      </div>
    </div>
  `,
  styleUrl: '../../../items/item-dialog.scss',
})
export class OffersDialog {
  protected readonly data = inject<OffersDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly itemData = inject(ItemDataService);
  protected readonly nameOf = offerName;

  protected readonly rows = computed(() => {
    const data = this.itemData.data();
    return this.data.offers.pending().map((offer) => {
      const { custom, catalogId } = offer.item;
      const entry =
        data && (custom ? customItemEntry(custom, offer.id, data) : data.catalog.get(catalogId));
      return { offer, entry: entry ?? null };
    });
  });

  constructor() {
    void this.itemData.load();
    this.data.offers.status.set(null);
    this.data.offers.error.set(null);
  }
}

@Injectable({ providedIn: 'root' })
export class OffersDialogService {
  private readonly dialog = inject(Dialog);

  open(data: OffersDialogData): void {
    this.dialog.open(OffersDialog, {
      data,
      ariaLabelledBy: 'offers-title',
      backdropClass: 'app-dialog-backdrop',
      // Not Close, which is below the offers: the dialog would open scrolled to its end.
      autoFocus: '#offers-title',
    });
  }
}
