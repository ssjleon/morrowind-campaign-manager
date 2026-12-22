import { Component, computed, inject, signal } from '@angular/core';
import { CarryEffect } from '../../../models';
import { carryEffects, carryText } from '../../../rules/carry';
import { formatParts } from '../../../rules/roll-parts';
import { removeEffect } from '../logic/actions';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';

/**
 * The load, the capacity and the encumbrance tier, with where the numbers come from, and the
 * Feather and Burden on the character: each with its source, its duration as text (never
 * counted) and its own Remove.
 */
@Component({
  selector: 'app-carry-weight',
  template: `
    <h3 id="load-heading" class="heading">
      Load: {{ load().load }} / {{ load().capacity }} lb · {{ load().tier }}
    </h3>
    @if (load().effects) {
      <p class="muted">{{ load().effects }}</p>
    }
    @if (effects().length) {
      <p class="muted">Load: {{ parts(load().loadParts) }} = {{ load().load }} lb</p>
      <p class="muted">Capacity: {{ parts(load().capacityParts) }} = {{ load().capacity }} lb</p>
      <ul class="badges" aria-label="Feather and Burden">
        @for (e of effects(); track e.id) {
          <li class="badge">
            <span>{{ text(e) }}</span>
            <span class="muted"
              >{{ e.source }}{{ e.duration ? ' · lasts ' + e.duration : '' }}</span
            >
            @if (!store.readOnly()) {
              <button type="button" class="small" (click)="remove(e)">
                Remove<span class="visually-hidden"> {{ text(e) }} ({{ e.source }})</span>
              </button>
            }
          </li>
        }
      </ul>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
    @if (!store.readOnly()) {
      <button type="button" class="small add" (click)="ui.openCarry()">
        Add Feather or Burden…
      </button>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    :host {
      display: block;
    }
    .heading {
      @include group-heading;
      margin-top: 0;
    }
    .muted {
      @include muted-small;
      margin: 0;
    }
    .badges {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin: $space-2 0;
    }
    .badge {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-1 $space-2;
      padding: $space-1 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
      overflow-wrap: anywhere;
    }
    .small {
      @include small-button;
    }
    .add {
      margin-top: $space-2;
    }
  `,
})
export class CarryWeight {
  protected readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);
  protected readonly load = computed(() => this.store.view()!.encumbrance);
  protected readonly effects = computed(() => carryEffects(this.store.state()?.effects ?? []));
  protected readonly problem = signal<string | null>(null);
  protected readonly parts = formatParts;
  protected readonly text = carryText;

  protected remove(effect: CarryEffect): void {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return;
    this.problem.set(this.store.apply(removeEffect(state, view, effect.id)));
  }
}
