import { Component, computed, inject, input } from '@angular/core';
import { knownEffects } from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import { SheetStore } from '../sheet-store';

/**
 * An ingredient's effects in order, as this character knows them (Armory, "Knowing an
 * ingredient"): known by training or learned by eating or brewing, the rest "???".
 */
@Component({
  selector: 'app-ingredient-effects',
  template: `
    <ol class="effects">
      @for (e of known(); track e.index) {
        <li [class.unknown]="!e.name">
          <span aria-hidden="true">{{ e.index + 1 }}. </span>
          @if (e.name) {
            {{ e.name }}
          } @else {
            <span aria-hidden="true">???</span><span class="visually-hidden">unknown effect</span>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
    }
    .effects {
      display: flex;
      flex-wrap: wrap;
      gap: 0 $space-3;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: $font-size-small;
    }
    .unknown {
      color: $color-text-muted;
    }
  `,
})
export class IngredientEffects {
  readonly entry = input.required<CatalogEntry>();
  private readonly store = inject(SheetStore);

  protected readonly known = computed(() =>
    knownEffects(
      this.entry().id,
      this.entry().ingredientEffects ?? [],
      this.store.view()?.alchemy.knownCount ?? 1,
      this.store.state()?.learnedIngredientEffects ?? {},
    ),
  );
}
