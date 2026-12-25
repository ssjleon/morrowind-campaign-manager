import { Component, computed, inject } from '@angular/core';
import { spendExertion } from '../logic/feature-actions';
import { refusal, RollOutcome } from '../roller';
import { SheetStore } from '../sheet-store';
import { ExertionRow } from './exertion-row';
import { RollButton } from './roll-button';

/**
 * Exertions (Basic Rules, Fatigue Costs): Sprint and Leap, and with a shield Block (a
 * reaction roll) and Shield bash (damage), which ask how to roll first. Each pays its fatigue
 * before its roll; while Weary or too loaded they are refused, with the reason written out. Heavy armor's fatigue per round is a reminder with a button to pay it.
 */
@Component({
  selector: 'app-exertions-panel',
  imports: [ExertionRow, RollButton],
  template: `
    @if (sharedProblem(); as p) {
      <p class="note">{{ p }}</p>
    }
    <ul class="list">
      @for (e of view().exertions; track e.id) {
        <li class="row">
          <app-exertion-row [exertion]="e" [showProblem]="!sharedProblem()" />
        </li>
      }
      @if (view().heavyArmorFatigue; as heavy) {
        <li class="row">
          <span class="name">Heavy armor</span>
          @if (heavy.cost) {
            <span class="note">1 fatigue each round you move or attack</span>
            <app-roll-button
              variant="action"
              text="Pay 1"
              label="Heavy armor fatigue this round"
              [run]="payHeavy"
            />
          } @else {
            <span class="note">No fatigue ({{ heavy.source }})</span>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      padding: $space-1 0;
    }
    .row + .row {
      border-top: 1px solid $color-brass-dark;
    }
    .name {
      flex: 1;
      color: $color-heading;
    }
    .note {
      @include muted-small;
    }
    p.note {
      margin: 0 0 $space-2;
    }
    app-exertion-row {
      flex: 1;
    }
  `,
})
export class ExertionsPanel {
  protected readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);
  /** The reason, when every exertion has the same one (Weary, Overloaded): said once. */
  protected readonly sharedProblem = computed(() => {
    const [first, ...rest] = this.view().exertions;
    return first.problem && rest.every((e) => e.problem === first.problem) ? first.problem : null;
  });

  protected readonly payHeavy = (): RollOutcome => {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return refusal('Heavy armor', 'The sheet is still loading');
    if (view.pools.fatigue.current === 0) return refusal('Heavy armor', 'Fatigue is already 0');
    const result = spendExertion(
      state,
      view,
      { id: 'sprint', label: 'Heavy armor', cost: 1, costParts: [], problem: null },
      'Heavy armor this round',
    );
    const problem = this.store.apply(result);
    if (problem || !('log' in result)) return refusal('Heavy armor', problem ?? '');
    return {
      title: 'Heavy armor',
      total: null,
      detail: result.log.text,
      critical: false,
      autoMiss: false,
      note: null,
      followUps: [],
    };
  };
}
