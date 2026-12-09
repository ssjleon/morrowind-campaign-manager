import { Component, computed, inject } from '@angular/core';
import { changeGold } from '../logic/actions';
import { inventoryRows } from '../logic/items';
import { SheetStore } from '../sheet-store';
import { AmountControl } from './amount-control';
import { InventoryItemRow } from './inventory-item';

/**
 * Gold, the load, and the inventory. Items come from the Armory tab (bought or added) or,
 * later, from the campaign's DM; each row has its own actions (inventory-item.ts).
 */
@Component({
  selector: 'app-inventory-tab',
  imports: [AmountControl, InventoryItemRow],
  template: `
    <section class="block" aria-labelledby="gold-heading">
      <h3 id="gold-heading" class="heading">Gold: {{ gold() }}</h3>
      <app-amount-control label="Gold" [actions]="goldActions" />
    </section>

    <section class="block" aria-labelledby="load-heading">
      <h3 id="load-heading" class="heading">
        Load: {{ load().weight }} / {{ load().capacity }} lb · {{ load().tier }}
      </h3>
      @if (load().effects) {
        <p class="muted">{{ load().effects }}</p>
      }
    </section>

    <section aria-labelledby="items-heading">
      <h3 id="items-heading" class="heading">Items</h3>
      @switch (store.inventoryState()) {
        @case ('loading') {
          <p class="muted" role="status">Loading your items…</p>
        }
        @case ('error') {
          <p class="field-error" role="alert">
            Couldn't load your items. Reload the page to try again.
          </p>
        }
        @default {
          @if (store.catalogState() === 'loading') {
            <p class="muted" role="status">Loading item details…</p>
          } @else if (store.catalogState() === 'error') {
            <p class="field-error" role="alert">
              Couldn't load the item details.
              <button type="button" class="small" (click)="store.loadFullCatalog()">Retry</button>
            </p>
          }
          @if (rows().length) {
            <ul class="list">
              @for (r of rows(); track r.key) {
                <li><app-inventory-item [row]="r" /></li>
              }
            </ul>
          } @else {
            <p class="muted">No items yet. Buy or add some in the Armory tab.</p>
          }
        }
      }
    </section>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .block {
      margin-bottom: $space-4;
    }
    .heading {
      @include group-heading;
      margin-top: 0;
    }
    .muted {
      @include muted-small;
      margin: 0;
    }
    .list {
      @include plain-list;
    }
    .list > li + li {
      border-top: 1px solid $color-brass-dark;
    }
    .small {
      @include small-button;
    }
    .field-error {
      flex-basis: 100%;
      margin: 0;
    }
  `,
})
export class InventoryTab {
  protected readonly store = inject(SheetStore);

  protected readonly gold = computed(() => this.store.state()?.gold ?? 0);
  protected readonly load = computed(() => this.store.view()!.encumbrance);

  protected readonly goldActions = [
    { label: 'Add', run: (n: number) => this.store.apply(changeGold(this.store.state()!, n)) },
    { label: 'Spend', run: (n: number) => this.store.apply(changeGold(this.store.state()!, -n)) },
  ];

  /** Equipped first, then by name; identical plain items stacked. */
  protected readonly rows = computed(() =>
    inventoryRows(this.store.items(), this.store.catalog(), this.store.view()?.proficiencies),
  );
}
