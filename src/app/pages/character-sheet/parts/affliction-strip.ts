import { Component, computed, inject } from '@angular/core';
import { defenseName } from '../logic/actions';
import { SheetStore } from '../sheet-store';
import { afflictionLabel } from './afflictions-panel';

/**
 * The active conditions, weaknesses, resistances and immunities as compact badges under the
 * header, in every layout. Only a reminder: they are added and removed in Effects &
 * Afflictions.
 */
@Component({
  selector: 'app-affliction-strip',
  template: `
    @if (badges().length) {
      <ul class="strip" aria-label="Active effects and afflictions">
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
    // No badges: no empty grid row on the sheet.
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
export class AfflictionStrip {
  private readonly store = inject(SheetStore);
  protected readonly badges = computed(() => [
    ...(this.store.view()?.conditions ?? []).map((c) => ({
      key: `condition:${c.id}`,
      name: c.name,
      duration: c.duration,
      title: [afflictionLabel(c.from, null), c.text].filter(Boolean).join(': '),
      tone: c.id === 'invisible' ? 'good' : 'bad',
    })),
    ...(this.store.state()?.addedDefenses ?? []).map((d) => ({
      key: d.id,
      name: defenseName(d),
      duration: d.duration,
      title: afflictionLabel(d.source, d.duration),
      tone: d.defense === 'weakness' ? 'bad' : 'good',
    })),
  ]);
}
