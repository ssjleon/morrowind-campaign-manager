import { Component, input } from '@angular/core';
import { AfflictionBadge } from '../logic/affliction-badges';

/**
 * Conditions, weaknesses, resistances and immunities as compact badges: under the sheet's
 * header (AfflictionStrip) and on the DM's party cards. Only a reminder, nothing to click.
 */
@Component({
  selector: 'app-badge-strip',
  template: `
    @if (badges().length) {
      <ul class="strip" [attr.aria-label]="label()">
        @for (b of badges(); track b.key) {
          <li [class]="b.tone" [title]="b.title">
            {{ b.name }}
            @if (b.duration) {
              <span class="duration">{{ b.duration }}</span>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    // No badges: no empty grid row.
    :host:empty {
      display: none;
    }
    .strip {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-2;
    }
    li {
      padding: 0 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
      font-size: $font-size-small;
    }
    .bad {
      border-color: $color-error-border;
    }
    .duration {
      color: $color-text-muted;
    }
  `,
})
export class BadgeStrip {
  readonly badges = input.required<AfflictionBadge[]>();
  readonly label = input('Active effects and afflictions');
}
