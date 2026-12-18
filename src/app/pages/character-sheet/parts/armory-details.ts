import { Component, computed, inject, input, signal } from '@angular/core';
import { CatalogEntry, CATEGORY_LABEL } from '../../../rules/catalog';
import { InventoryActions } from '../inventory-actions';
import { buyProblem, buyTotal, quantityProblem } from '../logic/armory-actions';
import { SheetStore } from '../sheet-store';
import { IngredientEffects } from './ingredient-effects';

const KIND_TEXT: Record<string, string> = {
  strikes: 'Strikes (goes off on every hit, one use each)',
  used: 'Used (an action or bonus action, one use each)',
  constant: 'Constant (always on while worn or held)',
  special: 'No enchantment',
};

let nextId = 0;

/**
 * An Armory entry's full details (base item, enchantment, uses, where it's found; for
 * scrolls the spell) with Buy and Add. Stackable items get a quantity; Buy charges
 * price × quantity and is disabled, with the reason, when it can't be bought.
 */
@Component({
  selector: 'app-armory-details',
  imports: [IngredientEffects],
  template: `
    @let e = entry();
    <div class="details">
      <dl>
        <dt>Category</dt>
        <dd>{{ categoryLabel() }}{{ e.slot ? ' · ' + e.slot : '' }}</dd>
        @if (e.baseName) {
          <dt>Base item</dt>
          <dd>{{ e.baseName }}</dd>
        }
        @if (e.weapon) {
          <dt>Weapon</dt>
          <dd>
            {{ e.weapon.skill }} · {{ e.keyStat }} ·
            {{ e.weapon.hands === 2 ? 'two-handed' : 'one-handed' }}
            @if (e.weapon.properties.length) {
              · {{ e.weapon.properties.join(', ') }}
            }
          </dd>
        } @else if (e.keyStat) {
          <dt>{{ e.armor ? 'Armor' : e.shield ? 'Shield' : 'Key stat' }}</dt>
          <dd>{{ e.armorType ? e.armorType + ' · ' : '' }}{{ e.keyStat }}</dd>
        }
        @if (e.durability) {
          <dt>Durability</dt>
          <dd>{{ e.durability }}</dd>
        }
        @if (e.repairTool; as t) {
          <dt>Repair tool</dt>
          <dd>Armorer check × {{ t.multiplier }} · {{ t.uses }} uses</dd>
        }
        @if (e.rarity !== 'common') {
          <dt>Rarity</dt>
          <dd>{{ e.rarity }}</dd>
        }
        @if (e.quality) {
          <dt>Quality</dt>
          <dd>{{ e.quality }}</dd>
        }
        @if (e.enchantment; as en) {
          <dt>Enchantment</dt>
          <dd>
            <span class="kind">{{ kindText(en.kind) }}</span>
            {{ en.text }}
          </dd>
          @if (en.uses || en.usesText) {
            <dt>Uses</dt>
            <dd>
              {{ en.usesText ?? en.uses }}
              @if (en.charge && en.costPerUse && !en.usesText) {
                (charge {{ en.charge }}, {{ en.costPerUse }} per use)
              }
            </dd>
          }
          @if (en.saveDC) {
            <dt>Save DC / spell attack</dt>
            <dd>{{ en.saveDC }} / +{{ en.spellAttack }}</dd>
          }
        }
        @if (spell(); as s) {
          <dt>Spell</dt>
          <dd>
            <strong>{{ s.name }}</strong> ({{ s.level }} {{ s.school }}, {{ s.magicka }} magicka,
            {{ s.castTime }}). {{ s.description }}
          </dd>
          <dt>Reading</dt>
          <dd>
            An action and an Enchant check against DC {{ e.scroll!.readDC }}. Cast with DC
            {{ e.scroll!.saveDC }} / +{{ e.scroll!.spellAttack }}; no magicka needed.
          </dd>
        }
        @if (e.ingredientEffects) {
          <dt>Effects</dt>
          <dd><app-ingredient-effects [entry]="e" /></dd>
        }
        @if (e.description) {
          <dt>Description</dt>
          <dd>{{ e.description }}</dd>
        }
        @if (e.note) {
          <dt>Note</dt>
          <dd>{{ e.note }}</dd>
        }
        @if (e.where) {
          <dt>Where</dt>
          <dd>{{ e.where }}</dd>
        }
      </dl>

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
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: $space-1 $space-3;
      margin: 0 0 $space-3;
      font-size: $font-size-small;
    }
    dt {
      color: $color-text-muted;
    }
    dd {
      margin: 0;
    }
    .kind {
      display: block;
      color: $color-heading;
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
    @container (max-width: 26rem) {
      dl {
        grid-template-columns: 1fr;
      }
      dd {
        margin-bottom: $space-1;
      }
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
  protected readonly categoryLabel = computed(() => CATEGORY_LABEL[this.entry().category]);
  protected readonly spell = computed(() => {
    const id = this.entry().scroll?.spellId;
    return id ? this.store.data()?.spells.spells.find((s) => s.id === id) : undefined;
  });

  protected kindText(kind: string): string {
    return KIND_TEXT[kind] ?? kind;
  }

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
