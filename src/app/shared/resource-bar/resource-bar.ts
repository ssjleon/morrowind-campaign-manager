import { Component, computed, input } from '@angular/core';

export type ResourceKind = 'health' | 'magicka' | 'fatigue';

const LABELS: Record<ResourceKind, string> = {
  health: 'Health',
  magicka: 'Magicka',
  fatigue: 'Fatigue',
};

/**
 * A Health / Magicka / Fatigue bar with "current/max" written inside, like the game's HUD.
 *
 *   <app-resource-bar kind="health" [current]="12" [max]="20" />
 */
@Component({
  selector: 'app-resource-bar',
  template: `
    <div
      class="bar"
      [class]="kind()"
      role="meter"
      [attr.aria-label]="label()"
      aria-valuemin="0"
      [attr.aria-valuemax]="max()"
      [attr.aria-valuenow]="current()"
      [attr.aria-valuetext]="current() + ' of ' + max()"
    >
      <div class="fill" [style.width.%]="percent()"></div>
      <span class="text" aria-hidden="true">{{ current() }}/{{ max() }}</span>
    </div>
  `,
  styleUrl: './resource-bar.scss',
})
export class ResourceBar {
  readonly kind = input.required<ResourceKind>();
  readonly current = input.required<number>();
  readonly max = input.required<number>();

  protected readonly label = computed(() => LABELS[this.kind()]);
  protected readonly percent = computed(() => {
    const max = this.max();
    return max > 0 ? Math.min(100, Math.max(0, (this.current() / max) * 100)) : 0;
  });
}
