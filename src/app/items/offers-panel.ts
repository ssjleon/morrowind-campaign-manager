import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { canClear, OFFER_STATUS_LABEL, offerName, sortOffers } from '../campaigns/offers';
import { reportWriteError, withTimeout } from '../core/firestore-errors';
import { Offer, WithId } from '../models';
import { OfferBackend } from '../services/offer-backend';

/**
 * The DM's live list of what they offered: waiting, accepted, declined, withdrawn. A waiting
 * one can be withdrawn; Clear answered removes the finished ones from the list (never the
 * items). On the campaign page and the DM screen.
 */
@Component({
  selector: 'app-offers-panel',
  template: `
    @if (failed()) {
      <p class="error" role="alert">Couldn't load the offers.</p>
    } @else if (!offers()) {
      <p class="muted" role="status">Loading the offers…</p>
    } @else if (!offers()!.length) {
      <p class="muted">
        Nothing offered yet. Use Give item under a character; it reaches their inventory when the
        player accepts.
      </p>
    } @else {
      <ul>
        @for (o of offers(); track o.id) {
          <li>
            <div>
              <strong>{{ nameOf(o) }}</strong> to {{ o.characterName }}
              <span [class]="'state ' + o.status">{{ label[o.status] }}</span>
              @if (o.quiet) {
                <span class="muted">· not announced</span>
              }
              @if (o.message) {
                <p class="muted">“{{ o.message }}”</p>
              }
            </div>
            @if (o.status === 'pending') {
              <button type="button" class="small" [disabled]="busy()" (click)="withdraw(o)">
                Withdraw<span class="visually-hidden">
                  {{ nameOf(o) }} offered to {{ o.characterName }}</span
                >
              </button>
            }
          </li>
        }
      </ul>
      @if (answered().length) {
        <button type="button" class="small" [disabled]="busy()" (click)="clear()">
          Clear answered ({{ answered().length }})
        </button>
      }
    }
    @if (error(); as e) {
      <p class="error" role="alert">{{ e }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    ul {
      @include plain-list;
      margin-bottom: $space-3;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-3;
      align-items: center;
      justify-content: space-between;
      padding: $space-2 0;
      overflow-wrap: anywhere;
    }
    li + li {
      border-top: 1px solid $color-brass-dark;
    }
    .muted {
      @include muted-small;
      margin: 0;
    }
    .state {
      display: block;
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .pending {
      color: $color-heading;
    }
    .accepted {
      color: $color-success-text;
    }
    .small {
      @include small-button;
    }
    .error {
      color: $color-error-text;
    }
  `,
})
export class OffersPanel {
  readonly campaignId = input.required<string>();
  private readonly backend = inject(OfferBackend);

  private readonly list = signal<WithId<Offer>[] | null>(null);
  protected readonly offers = computed(() => {
    const list = this.list();
    return list && sortOffers(list);
  });
  protected readonly answered = computed(() => (this.list() ?? []).filter(canClear));
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly label = OFFER_STATUS_LABEL;
  protected readonly nameOf = offerName;

  constructor() {
    effect((onCleanup) => {
      const id = this.campaignId();
      const stop = untracked(() =>
        this.backend.watchAll(
          id,
          (offers) => {
            this.list.set(offers);
            this.failed.set(false);
          },
          () => this.failed.set(true),
        ),
      );
      onCleanup(stop);
    });
  }

  protected withdraw(offer: WithId<Offer>): Promise<void> {
    return this.run('Withdrawing the offer', () =>
      this.backend.withdraw(this.campaignId(), offer.id),
    );
  }

  protected clear(): Promise<void> {
    const ids = this.answered().map((o) => o.id);
    return this.run('Clearing the offers', () => this.backend.clear(this.campaignId(), ids));
  }

  private async run(context: string, action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await withTimeout(action());
    } catch (error) {
      this.error.set(`${context} didn't work: ${reportWriteError(context, error)}`);
    } finally {
      this.busy.set(false);
    }
  }
}
