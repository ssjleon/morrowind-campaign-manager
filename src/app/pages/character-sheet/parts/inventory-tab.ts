import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { InventoryItem, WithId } from '../../../models';
import { equipmentData } from '../logic/derive';
import {
  canEquip,
  isEquipped,
  itemDetail,
  itemName,
  itemQuantity,
  weightText,
} from '../logic/items';
import { changeGold } from '../logic/actions';
import { DEV_TOOLS_COMPONENT } from '../../../dev/dev-tools-token';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { SheetStore } from '../sheet-store';
import { AmountControl } from './amount-control';

interface ItemRow {
  item: WithId<InventoryItem>;
  name: string;
  detail: string;
  quantity: number;
  weight: string;
  equippable: boolean;
  equipped: boolean;
}

/**
 * Gold, the load, and the inventory. The player equips, unequips and drops items; only
 * the DM adds them (and, in development with the emulator, the test-item picker).
 */
@Component({
  selector: 'app-inventory-tab',
  imports: [AmountControl, NgComponentOutlet],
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
          @if (rows().length) {
            <ul class="list">
              @for (r of rows(); track r.item.id) {
                <li class="item" [class.equipped]="r.equipped">
                  <div class="main">
                    <span class="name">
                      {{ r.name }}
                      @if (r.quantity > 1) {
                        <span class="muted">× {{ r.quantity }}</span>
                      }
                      @if (r.equipped) {
                        <span class="tag">Equipped</span>
                      }
                    </span>
                    <span class="muted"
                      >{{ r.detail }}{{ r.detail ? ' · ' : '' }}{{ r.weight }} lb</span
                    >
                  </div>
                  <div class="buttons">
                    @if (r.equippable) {
                      <button type="button" class="small" (click)="toggleEquip(r)">
                        {{ r.equipped ? 'Unequip' : 'Equip'
                        }}<span class="visually-hidden"> {{ r.name }}</span>
                      </button>
                    }
                    <button type="button" class="small" (click)="drop(r, 1)">
                      {{ r.quantity > 1 ? 'Drop 1' : 'Drop'
                      }}<span class="visually-hidden"> {{ r.name }}</span>
                    </button>
                    @if (r.quantity > 1) {
                      <button type="button" class="small" (click)="drop(r, r.quantity)">
                        Drop all<span class="visually-hidden"> {{ r.name }}</span>
                      </button>
                    }
                  </div>
                  @if (problems()[r.item.id]; as p) {
                    <p class="field-error" role="alert">{{ p }}</p>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="muted">No items yet. Your DM adds items during the campaign.</p>
          }
        }
      }
    </section>

    @if (devTools) {
      <ng-container *ngComponentOutlet="devTools; inputs: { characterId: store.character()!.id }" />
    }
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
    .item {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: $space-2;
      padding: $space-2 0;
    }
    .item + .item {
      border-top: 1px solid $color-brass-dark;
    }
    .main {
      display: grid;
      gap: 0.125rem;
    }
    .equipped .name {
      color: $color-heading;
    }
    .tag {
      margin-left: $space-1;
      padding: 0 $space-1;
      border: 1px solid $color-brass;
      border-radius: $radius;
      font-size: $font-size-small;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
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
  private readonly confirm = inject(ConfirmService);
  /** The dev-only test item picker; null in production builds (swapped by fileReplacements). */
  protected readonly devTools = inject(DEV_TOOLS_COMPONENT);

  protected readonly gold = computed(() => this.store.state()?.gold ?? 0);
  protected readonly load = computed(() => this.store.view()!.encumbrance);
  protected readonly problems = signal<Record<string, string | null>>({});

  protected readonly goldActions = [
    { label: 'Add', run: (n: number) => this.store.apply(changeGold(this.store.state()!, n)) },
    { label: 'Spend', run: (n: number) => this.store.apply(changeGold(this.store.state()!, -n)) },
  ];

  /** Equipped items first, then by name. */
  protected readonly rows = computed((): ItemRow[] => {
    const data = equipmentData(this.store.data()!);
    return this.store
      .items()
      .map((item) => ({
        item,
        name: itemName(item, data),
        detail: itemDetail(item, data),
        quantity: itemQuantity(item),
        weight: weightText(item, data),
        equippable: canEquip(item),
        equipped: isEquipped(item),
      }))
      .sort((a, b) => Number(b.equipped) - Number(a.equipped) || a.name.localeCompare(b.name));
  });

  private setProblem(id: string, problem: string | null): void {
    this.problems.update((all) => ({ ...all, [id]: problem }));
  }

  protected async toggleEquip(r: ItemRow): Promise<void> {
    this.setProblem(r.item.id, null);
    this.setProblem(r.item.id, await this.store.setEquipped(r.item, !r.equipped));
  }

  protected async drop(r: ItemRow, count: number): Promise<void> {
    this.setProblem(r.item.id, null);
    const what = count > 1 ? `${count} × ${r.name}` : r.name;
    const ok = await this.confirm.ask({
      title: `Drop ${what}?`,
      message: 'Dropped items are gone from your inventory. Only your DM can give them back.',
      confirmLabel: 'Drop',
    });
    if (ok) this.setProblem(r.item.id, await this.store.drop(r.item, count));
  }
}
