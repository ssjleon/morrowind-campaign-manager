import { Component, input } from '@angular/core';
import { KnownEffect } from '../../../rules/alchemy';

/**
 * An ingredient's effects in order, as the reader knows them (Armory, "Knowing an ingredient"):
 * the ones a character knows by training, eating or brewing, the rest "???"; the DM sees all.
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
  readonly known = input.required<readonly KnownEffect[]>();
}
