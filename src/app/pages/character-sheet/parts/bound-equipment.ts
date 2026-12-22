import { Component, computed, inject, signal } from '@angular/core';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';

/**
 * The bound weapons, armor and shield a spell put on the character (rules/bound.ts), one row
 * per spell with what it gives, what it set aside and "End spell". They aren't inventory
 * items, so nothing else can be done with them. Nothing is shown when none is active.
 */
@Component({
  selector: 'app-bound-equipment',
  template: `
    @if (bound().length) {
      <ul class="list" aria-label="Bound equipment">
        @for (b of bound(); track b.id) {
          <li class="row">
            <div class="main">
              <span class="name"
                >{{ b.name }} <span class="tag">Bound</span> <span class="tag">Equipped</span></span
              >
              <span class="muted">{{ b.detail }}</span>
              <span class="muted"
                >{{ b.source === b.name ? '' : 'From ' + b.source + ' · '
                }}{{ b.duration ? 'lasts ' + b.duration : 'until you end it' }}</span
              >
              @if (b.replaced.length) {
                <span class="muted">Set aside until it ends: {{ b.replaced.join(', ') }}</span>
              }
            </div>
            @if (!store.readOnly()) {
              <button type="button" class="small" (click)="problem.set(ui.removeEffect(b.id))">
                End spell<span class="visually-hidden">: {{ b.name }}</span>
              </button>
            }
          </li>
        }
      </ul>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
      display: grid;
      gap: $space-2;
      margin-bottom: $space-3;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      padding: $space-1 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
    }
    .main {
      display: grid;
      flex: 1 1 12rem;
      gap: 0.125rem;
      overflow-wrap: anywhere;
    }
    .muted {
      @include muted-small;
    }
    .tag {
      margin-right: $space-1;
      padding: 0 $space-1;
      border: 1px solid $color-brass;
      border-radius: $radius;
      font-size: $font-size-small;
    }
    .small {
      @include small-button;
    }
  `,
})
export class BoundEquipment {
  protected readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);
  protected readonly bound = computed(() => this.store.view()?.bound ?? []);
  protected readonly problem = signal<string | null>(null);
}
