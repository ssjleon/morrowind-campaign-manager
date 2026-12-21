import { Component, computed, inject, input, signal } from '@angular/core';
import { ItemDetails } from '../../../items/item-details';
import { CatalogEntry } from '../../../rules/catalog';
import { InventoryActions } from '../inventory-actions';
import { buyProblem, buyTotal, quantityProblem } from '../logic/armory-actions';
import { SheetStore } from '../sheet-store';

let nextId = 0;

/**
 * An Armory entry's full details (base item, enchantment, uses, where it's found; for
 * scrolls the spell) with Buy and Add. Stackable items get a quantity; Buy charges
 * price × quantity and is disabled, with the reason, when it can't be bought.
 */
@Component({
  selector: 'app-armory-details',
  imports: [ItemDetails],
  template: `
    @let e = entry();
    <div class="details">
      <app-item-details
        [entry]="e"
        [spells]="store.data()?.spells?.spells ?? []"
        [known]="store.knownEffectsOf(e)"
      />

      @if (!store.readOnly()) {
        <div class="buy">
          @if (e.stackable) {
            <label [for]="qtyId">Quantity</label>
            <input
              [id]="qtyId"
              type="number"
              inputmode="numeric"
              min="1"
              max="999"
              [value]="quantityText()"
              (input)="quantityText.set($any($event.target).value)"
            />
          }
          <button
            type="button"
            class="button-primary small"
            [attr.aria-disabled]="buyBlocked() ? 'true' : null"
            [attr.aria-describedby]="buyBlocked() ? reasonId : null"
            [disabled]="busy()"
            (click)="buy()"
          >
            Buy{{ e.price !== null ? ' (' + total() + ' gold)' : '' }}
          </button>
          <button type="button" class="small" [disabled]="busy()" (click)="add()">
            Add (loot or gift)
          </button>
        </div>
        @if (e.price !== null && store.view()?.priceDiscount; as d) {
          <p class="reason">{{ d.label }}: you buy for {{ d.percent }}% less (rounded down).</p>
        }
        @if (buyBlocked(); as reason) {
          <p class="reason" [id]="reasonId">{{ reason }}</p>
        }
      }
      @if (message(); as m) {
        <p
          [class]="m.problem ? 'field-error' : 'done'"
          [attr.role]="m.problem ? 'alert' : 'status'"
        >
          {{ m.text }}
        </p>
      }
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .details {
      margin: 0 0 $space-3;
      padding: $space-2 $space-3;
      border-left: 2px solid $color-brass;
    }
    .buy {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
    input {
      width: 4.5rem;
      min-height: $touch-target-compact;
    }
    .small {
      @include small-button;
    }
    [aria-disabled='true'] {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .reason,
    .done {
      @include muted-small;
      margin: $space-1 0 0;
    }
    .field-error {
      margin: $space-1 0 0;
    }
  `,
})
export class ArmoryDetails {
  readonly entry = input.required<CatalogEntry>();

  protected readonly store = inject(SheetStore);
  private readonly actions = inject(InventoryActions);

  protected readonly qtyId = `armory-qty-${nextId}`;
  protected readonly reasonId = `armory-reason-${nextId++}`;
  protected readonly quantityText = signal('1');
  protected readonly busy = signal(false);
  protected readonly message = signal<{ text: string; problem: boolean } | null>(null);

  protected readonly quantity = computed(() => {
    const text = String(this.quantityText()).trim();
    return text === '' ? NaN : Number(text);
  });
  /** Price × quantity, less Trader's Eye. */
  protected readonly total = computed(() =>
    buyTotal(this.entry(), this.quantity() || 0, this.store.view()?.priceDiscount ?? null),
  );
  protected readonly buyBlocked = computed(() =>
    buyProblem(
      this.entry(),
      this.quantity(),
      this.store.state()?.gold ?? 0,
      this.store.view()?.priceDiscount ?? null,
    ),
  );

  private async run(action: () => Promise<string | null>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      const problem = await action();
      this.message.set(problem ? { text: problem, problem: true } : { text: done, problem: false });
      if (!problem) this.quantityText.set('1');
    } finally {
      this.busy.set(false);
    }
  }

  protected buy(): Promise<void> {
    const blocked = this.buyBlocked();
    if (blocked) {
      this.message.set({ text: blocked, problem: true });
      return Promise.resolve();
    }
    const e = this.entry();
    const qty = this.quantity();
    return this.run(() => this.actions.buy(e, qty), `Bought: ${e.name} is in your inventory.`);
  }

  protected add(): Promise<void> {
    const e = this.entry();
    const qty = this.quantity();
    const problem = quantityProblem(e, qty);
    if (problem) {
      this.message.set({ text: problem, problem: true });
      return Promise.resolve();
    }
    return this.run(() => this.actions.add(e, qty), `Added: ${e.name} is in your inventory.`);
  }
}
