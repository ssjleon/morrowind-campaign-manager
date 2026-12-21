import { Component, computed, input } from '@angular/core';
import { summaryParts } from '../campaigns/prepared-encounters';
import { PreparedEnemy } from '../models';
import { bestiaryColorClass } from '../shared/bestiary-color';

/**
 * A prepared encounter's enemies in one line, "3 Cliff Racer, 1 Ash Ghoul", each in its
 * Bestiary colour from the saved `color` key (no creatures.json needed). Older encounters
 * without the key show neutral until they are saved again. Inline, inside the list's summary
 * line; the colour mixin is used once, here.
 */
@Component({
  selector: 'app-enemy-summary',
  template: `
    @for (part of parts(); track $index; let last = $last) {
      <span class="part" [class]="colorOf(part.color)">{{ part.text }}</span>{{ last ? '' : ', ' }}
    } @empty {
      No enemies
    }
  `,
  styles: `
    @use 'mixins' as *;

    .part {
      @include bestiary-color;
    }
  `,
})
export class EnemySummary {
  readonly enemies = input.required<readonly PreparedEnemy[]>();
  protected readonly parts = computed(() => summaryParts(this.enemies()));
  protected readonly colorOf = bestiaryColorClass;
}
