import { Component, computed, inject, signal } from '@angular/core';
import { effectSuggestions } from '../../../rules/alchemy';
import { changeGold } from '../logic/actions';
import {
  emptyInventoryFilters,
  INVENTORY_TABS,
  InventoryFilters,
  inventoryList,
  InventorySort,
  InventoryTabId,
  rarityOptions,
} from '../logic/inventory-filter';
import { inventoryRows, InventoryRow } from '../logic/items';
import { InventoryActions } from '../inventory-actions';
import { SheetStore } from '../sheet-store';
import { tabMemoryKey } from './tab-memory';
import { AmountControl } from './amount-control';
import { EffectSearch } from './effect-search';
import { InventoryItemRow } from './inventory-item';
import { RollButton } from './roll-button';
import { TabBlock } from './tab-block';

/**
 * Gold, the load and brewing, then the inventory in category tabs (with counts), a search,
 * filters, a sort and 20 rows per page. Items come from the Armory tab (bought or added)
 * or, later, from the campaign's DM; each row has its own actions (inventory-item.ts).
 */
@Component({
  selector: 'app-inventory-tab',
  imports: [AmountControl, EffectSearch, InventoryItemRow, RollButton, TabBlock],
  template: `
    <section class="block" aria-labelledby="gold-heading">
      <h3 id="gold-heading" class="heading">Gold: {{ gold() }}</h3>
      @if (!store.readOnly()) {
        <app-amount-control label="Gold" [actions]="goldActions" />
      }
    </section>

    <section class="block" aria-labelledby="load-heading">
      <h3 id="load-heading" class="heading">
        Load: {{ load().weight }} / {{ load().capacity }} lb · {{ load().tier }}
      </h3>
      @if (load().effects) {
        <p class="muted">{{ load().effects }}</p>
      }
      @if (!store.readOnly()) {
        <div class="brew">
          <app-roll-button
            variant="action"
            text="Brew potion…"
            label="Brew a potion"
            [blocked]="brewBlocked()"
            [run]="brew"
          />
          @if (brewBlocked(); as reason) {
            <span class="muted">{{ reason }}</span>
          }
        </div>
      }
    </section>

    <section aria-labelledby="items-heading">
      <h3 id="items-heading" class="heading">Items</h3>
      @switch (store.inventoryState()) {
        @case ('loading') {
          <p class="muted" role="status">Loading items…</p>
        }
        @case ('error') {
          <p class="field-error" role="alert">
            Couldn't load the items. Reload the page to try again.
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
            <form class="filters" role="search" (submit)="$event.preventDefault()">
              <div class="field search">
                <label for="inventory-search">Search</label>
                <input
                  id="inventory-search"
                  type="search"
                  placeholder="Item name"
                  [value]="filters().search"
                  (input)="update({ search: $any($event.target).value })"
                />
              </div>
              @if (tab() === 'ingredients' || filters().effect) {
                <app-effect-search
                  class="search"
                  id="inventory-effect"
                  [suggestions]="effectOptions()"
                  [value]="filters().effect"
                  (valueChange)="update({ effect: $event })"
                />
              }
              <div class="field">
                <label for="inventory-rarity">Rarity</label>
                <select
                  id="inventory-rarity"
                  [value]="filters().rarity"
                  (change)="update({ rarity: $any($event.target).value })"
                >
                  <option value="">All</option>
                  @for (r of rarities(); track r) {
                    <option [value]="r">{{ r }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label for="inventory-sort">Sort</label>
                <select
                  id="inventory-sort"
                  [value]="sort()"
                  (change)="setSort($any($event.target).value)"
                >
                  <option value="name">Name</option>
                  <option value="value">Value (highest)</option>
                  <option value="weight">Weight (heaviest)</option>
                </select>
              </div>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="filters().equippedOnly"
                  (change)="update({ equippedOnly: $any($event.target).checked })"
                />
                Equipped only
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="filters().enchantedOnly"
                  (change)="update({ enchantedOnly: $any($event.target).checked })"
                />
                Enchanted only
              </label>
            </form>
            <div class="summary">
              <p class="muted" role="status">
                {{ list().total }} item{{ list().total === 1 ? '' : 's' }}
              </p>
              <button type="button" class="small" (click)="clear()">Clear filters</button>
            </div>
            <app-tab-block
              label="Item categories"
              prefix="inventory"
              [tabs]="tabs()"
              [memoryKey]="memoryKey()"
              [(selected)]="tab"
            >
              @if (list().page.items.length) {
                <ul class="list">
                  @for (r of list().page.items; track r.key) {
                    <li><app-inventory-item [row]="r" /></li>
                  }
                </ul>
              } @else {
                <p class="muted">No items match. Try fewer filters.</p>
              }
              @if (list().page.pages > 1) {
                <nav class="pager" aria-label="Inventory pages">
                  <button
                    type="button"
                    class="small"
                    [disabled]="list().page.page === 0"
                    (click)="go(-1)"
                  >
                    Prev
                  </button>
                  <span>Page {{ list().page.page + 1 }} of {{ list().page.pages }}</span>
                  <button
                    type="button"
                    class="small"
                    [disabled]="list().page.page >= list().page.pages - 1"
                    (click)="go(1)"
                  >
                    Next
                  </button>
                </nav>
              }
            </app-tab-block>
          } @else {
            <p class="muted">
              No items yet.{{ store.readOnly() ? '' : ' Buy or add some in the Armory tab.' }}
            </p>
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
      &:disabled {
        opacity: 0.5;
      }
    }
    .brew,
    .filters,
    .summary,
    .pager {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
      margin: $space-2 0;
    }
    .filters {
      align-items: flex-end;
    }
    .field {
      display: grid;
      gap: 0.125rem;
      font-size: $font-size-small;
    }
    .search {
      flex: 1 1 10rem;
    }
    .check {
      display: flex;
      gap: $space-1;
      align-items: center;
      min-height: 2.25rem;
      font-size: $font-size-small;
    }
    .field-error {
      flex-basis: 100%;
      margin: 0;
    }
  `,
})
export class InventoryTab {
  protected readonly store = inject(SheetStore);
  private readonly actions = inject(InventoryActions);

  protected readonly gold = computed(() => this.store.state()?.gold ?? 0);
  protected readonly load = computed(() => this.store.view()!.encumbrance);

  protected readonly goldActions = [
    { label: 'Add', run: (n: number) => this.store.apply(changeGold(this.store.state()!, n)) },
    { label: 'Spend', run: (n: number) => this.store.apply(changeGold(this.store.state()!, -n)) },
  ];

  /** Why Brew is disabled (it reads the store's signals, so it updates). */
  protected readonly brewBlocked = computed(() => this.actions.brewProblem());
  protected readonly brew = () => this.actions.brew();

  protected readonly tab = signal<string>('all');
  protected readonly filters = signal<InventoryFilters>(emptyInventoryFilters());
  protected readonly sort = signal<InventorySort>('name');
  /** The page shown in each tab (a tab opens where it was left; filters reset them). */
  private readonly pages = signal<Record<string, number>>({});
  protected readonly memoryKey = computed(() =>
    tabMemoryKey(this.store.character()?.id ?? '', 'inventory'),
  );

  /** Every row, identical plain items stacked. */
  protected readonly rows = computed(() =>
    inventoryRows(this.store.items(), this.store.catalog(), this.store.view()?.proficiencies),
  );
  protected readonly rarities = computed(() => rarityOptions(this.rows()));
  protected readonly list = computed(() =>
    inventoryList(
      this.rows(),
      this.tab() as InventoryTabId,
      this.filters(),
      this.sort(),
      this.pages()[this.tab()] ?? 0,
      this.known,
    ),
  );
  /** Known effects only, so neither the filter nor its suggestions reveal a "???". */
  private readonly known = (row: InventoryRow) =>
    row.entry ? this.store.knownEffectsOf(row.entry) : [];
  protected readonly effectOptions = computed(() =>
    effectSuggestions(
      this.rows()
        .filter((r) => r.entry?.ingredientEffects)
        .map(this.known),
    ),
  );
  protected readonly tabs = computed(() =>
    INVENTORY_TABS.map((t) => ({ id: t.id, label: `${t.label} (${this.list().counts[t.id]})` })),
  );

  protected update(change: Partial<InventoryFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
    this.pages.set({});
  }

  protected setSort(sort: InventorySort): void {
    this.sort.set(sort);
    this.pages.set({});
  }

  protected clear(): void {
    this.filters.set(emptyInventoryFilters());
    this.pages.set({});
  }

  protected go(step: number): void {
    const page = this.list().page.page + step;
    this.pages.update((p) => ({ ...p, [this.tab()]: page }));
  }
}
