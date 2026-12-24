import { Component, computed, inject, input } from '@angular/core';
import { CatalogEntry } from '../../../rules/catalog';
import { ITEM_DC_TEXT, MAKER_DC_TEXT } from '../../../rules/enchantment';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { schoolClass } from '../../../shared/spell-row/spell-facts';
import { scrollDetails } from '../logic/scroll-details';
import { SheetStore } from '../sheet-store';

/**
 * What a scroll in the inventory does: per spell its school colour and name, the facts
 * (level · cast time · duration · hit/save · damage), the numbers it is cast with and the
 * read DC; the spell text in a Details toggle to keep the row short.
 */
@Component({
  selector: 'app-scroll-details',
  imports: [InfoTip],
  template: `
    @if (view(); as v) {
      @for (s of v.spells; track s.name) {
        <div [class]="'spell ' + school(s.school)">
          <p class="line">
            <span class="name">{{ s.name }}</span>
            <span class="school">{{ s.school }}</span>
            @if (s.boundAt) {
              <span class="muted">written at {{ s.boundAt }}</span>
            }
          </p>
          <p class="muted">{{ s.facts.join(' · ') }}</p>
          <details>
            <summary>{{ v.homemade ? 'Spell text (at full strength)' : 'Effect' }}</summary>
            <p>{{ s.description }}</p>
          </details>
        </div>
      }
      <p class="muted">
        <app-info-tip
          [label]="(v.homemade ? 'Maker’s' : 'Scroll') + ' save DC ' + v.saveDC"
          [text]="v.homemade ? makerDC : itemDC"
        />
        · spell attack +{{ v.spellAttack }} · Read DC {{ v.readDC }} (Enchant check)
      </p>
    }
  `,
  styles: `
    @use 'sass:list';
    @use 'tokens' as *;
    @use 'sheet' as *;
    :host {
      display: grid;
      gap: $space-1;
      font-size: $font-size-small;
    }
    p {
      margin: 0;
    }
    .spell {
      padding-left: $space-2;
      border-left: 4px solid $color-brass;
    }
    .name {
      font-weight: $font-weight-bold;
      margin-right: $space-2;
    }
    .muted {
      @include muted-small;
    }
    summary {
      cursor: pointer;
    }
    @each $school, $colors in $school-colors {
      .school-#{$school} {
        border-left-color: list.nth($colors, 1);
        .school {
          color: list.nth($colors, 2);
        }
      }
    }
  `,
})
export class ScrollDetails {
  readonly entry = input.required<CatalogEntry>();
  private readonly store = inject(SheetStore);
  private readonly spellsById = computed(
    () => new Map((this.store.data()?.spells.spells ?? []).map((s) => [s.id, s])),
  );
  protected readonly view = computed(() => scrollDetails(this.entry(), this.spellsById()));
  protected readonly school = schoolClass;
  protected readonly makerDC = MAKER_DC_TEXT;
  protected readonly itemDC = ITEM_DC_TEXT;
}
