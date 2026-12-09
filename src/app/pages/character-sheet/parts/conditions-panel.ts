import { Component, computed, inject, signal } from '@angular/core';
import { ConditionId } from '../../../models';
import { Panel } from '../../../shared/panel/panel';
import { addCondition, removeCondition } from '../logic/actions';
import { ConditionView } from '../logic/derive';
import { SheetStore } from '../sheet-store';

const CAUSE: Record<ConditionView['source'], string> = {
  player: '',
  fatigue: 'from Fatigue 0',
  health: 'from Health 0',
};

let nextId = 0;

/**
 * Conditions (Basic Rules, Conditions), like Active effects: badges the player adds and
 * removes, plus the ones that come with Fatigue 0 (Collapsed, Prone) and Health 0
 * (Unconscious, Paralyzed, Prone), which end with their cause. Each badge opens the
 * book's text.
 */
@Component({
  selector: 'app-conditions-panel',
  imports: [Panel],
  template: `
    <app-panel heading="Conditions">
      @if (view().conditions.length) {
        <ul class="badges">
          @for (c of view().conditions; track c.id) {
            <li class="badge" [class.auto]="c.source !== 'player'">
              <button
                type="button"
                class="name"
                [attr.aria-expanded]="open() === c.id"
                [attr.aria-controls]="id + '-' + c.id"
                (click)="toggle(c.id)"
              >
                {{ c.name }}
                @if (cause(c); as why) {
                  <span class="source">({{ why }})</span>
                }
              </button>
              @if (c.source === 'player') {
                <button type="button" class="remove" (click)="remove(c.id)">
                  <span aria-hidden="true">×</span>
                  <span class="visually-hidden">Remove {{ c.name }}</span>
                </button>
              }
            </li>
          }
        </ul>
        @for (c of view().conditions; track c.id) {
          @if (open() === c.id) {
            <p class="text" [id]="id + '-' + c.id">
              <strong>{{ c.name }}:</strong> {{ c.text }}
            </p>
          }
        }
      } @else {
        <p class="empty">No conditions.</p>
      }
      <form class="add" (submit)="$event.preventDefault(); add()">
        <label class="visually-hidden" [for]="id + '-pick'">Condition to add</label>
        <select
          [id]="id + '-pick'"
          [value]="picked()"
          (change)="picked.set($any($event.target).value)"
        >
          <option value="">Pick a condition</option>
          @for (r of choices(); track r.id) {
            <option [value]="r.id">{{ r.name }}</option>
          }
        </select>
        <button type="submit" class="small" [disabled]="!picked()">Add condition</button>
      </form>
      @if (problem(); as p) {
        <p class="field-error" role="alert">{{ p }}</p>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .badges {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin-bottom: $space-2;
    }
    .badge {
      display: flex;
      align-items: center;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
    }
    .badge.auto {
      border-style: dashed;
    }
    .name,
    .remove {
      min-height: $touch-target-compact;
      border: 0;
      background: none;
      color: $color-text;
      font: inherit;
      cursor: pointer;
      &:hover {
        color: $color-heading;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .name {
      padding: 0 $space-2;
    }
    .remove {
      min-width: $touch-target-compact;
      font-size: 1.25rem;
    }
    .source,
    .empty {
      @include muted-small;
    }
    .text {
      margin: 0 0 $space-2;
      font-size: $font-size-small;
    }
    .empty {
      margin: 0 0 $space-2;
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
    select {
      min-height: $touch-target-compact;
    }
    .small {
      @include small-button;
    }
  `,
})
export class ConditionsPanel {
  private readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly id = `conditions-${nextId++}`;
  protected readonly open = signal<ConditionId | null>(null);
  protected readonly picked = signal<ConditionId | ''>('');
  protected readonly problem = signal<string | null>(null);

  /** Conditions not on the character yet. */
  protected readonly choices = computed(() => {
    const on = new Set(this.view().conditions.map((c) => c.id));
    return this.view().conditionRules.filter((r) => !on.has(r.id));
  });

  protected cause(c: ConditionView): string {
    return CAUSE[c.source];
  }

  protected toggle(id: ConditionId): void {
    this.open.update((current) => (current === id ? null : id));
  }

  protected add(): void {
    const id = this.picked();
    const state = this.store.state();
    if (!id || !state) return;
    const problem = this.store.apply(addCondition(state, this.view(), id));
    this.problem.set(problem);
    if (!problem) this.picked.set('');
  }

  protected remove(id: ConditionId): void {
    const state = this.store.state();
    if (!state) return;
    this.problem.set(this.store.apply(removeCondition(state, this.view(), id)));
    if (this.open() === id) this.open.set(null);
  }
}
