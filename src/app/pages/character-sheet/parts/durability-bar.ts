import { Component, computed, input } from '@angular/core';
import { Durability } from '../../../rules/durability';

/**
 * A damaged item's durability: a thin bar with "Durability 350 / 450". Shown only
 * below full (normal hits never lower it); the text always carries the numbers.
 */
@Component({
  selector: 'app-durability-bar',
  template: `
    @if (shown(); as d) {
      <span class="track" aria-hidden="true"
        ><span class="fill" [class.low]="percent() <= 25" [style.width.%]="percent()"></span
      ></span>
      <span class="text" [class.broken]="d.broken">Durability {{ d.current }} / {{ d.full }}</span>
    }
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 $space-2;
      font-size: $font-size-small;
    }
    :host:empty {
      display: none;
    }
    .track {
      width: 5rem;
      height: 0.375rem;
      border: 1px solid $color-brass-dark;
      background: $color-bar-track;
    }
    .fill {
      display: block;
      height: 100%;
      background: $color-brass-light;
    }
    .fill.low {
      background: $color-error-text;
    }
    .text {
      color: $color-text-muted;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .text.broken {
      color: $color-error-text;
    }
  `,
})
export class DurabilityBar {
  readonly durability = input.required<Durability | null>();

  protected readonly shown = computed(() => {
    const d = this.durability();
    return d && d.current < d.full ? d : null;
  });
  protected readonly percent = computed(() => {
    const d = this.durability();
    return d ? (d.current / d.full) * 100 : 0;
  });
}
