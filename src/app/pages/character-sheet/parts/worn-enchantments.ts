import { Component, computed, inject } from '@angular/core';
import { SheetStore } from '../sheet-store';

/**
 * The Constant items in use: what the sheet already counts, and what the player does at the
 * table (per-turn effects, reflected spells, darkvision...). Nothing to press: an item's
 * effects come and go with Equip and Unequip.
 */
@Component({
  selector: 'app-worn-enchantments',
  template: `
    @if (worn().length) {
      <h3>Worn enchantments</h3>
      <ul>
        @for (w of worn(); track w.itemId) {
          <li>
            <strong>{{ w.name }}</strong>
            @if (w.applied.length) {
              <p><span class="label">Counted:</span> {{ w.applied.join(', ') }}</p>
            }
            @if (w.byHand.length) {
              <p><span class="label">By hand:</span> {{ w.byHand.join(' ') }}</p>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    h3 {
      margin: 0 0 $space-1;
      font-size: $font-size-base;
    }
    ul {
      @include plain-list;
      margin-bottom: $space-3;
    }
    li + li {
      margin-top: $space-2;
    }
    p {
      margin: 0;
      font-size: $font-size-small;
      overflow-wrap: anywhere;
    }
    .label {
      color: $color-text-muted;
    }
  `,
})
export class WornEnchantments {
  private readonly store = inject(SheetStore);
  protected readonly worn = computed(() => this.store.view()?.wornEnchantments ?? []);
}
