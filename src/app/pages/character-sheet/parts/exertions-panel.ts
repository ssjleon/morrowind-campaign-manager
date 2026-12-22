import { Component, computed, inject } from '@angular/core';
import { formatParts } from '../../../rules/roll-parts';
import { ExertionView } from '../logic/derive';
import { spendExertion } from '../logic/feature-actions';
import { D20Request, refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

/**
 * Exertions (Basic Rules, Fatigue Costs): Sprint and Leap, and with a shield Block (a
 * reaction roll) and Shield bash (damage), which ask how to roll first. Each pays its fatigue
 * before its roll; while Weary or too loaded they are refused, with the reason written out. Heavy armor's fatigue per round is a reminder with a button to pay it.
 */
@Component({
  selector: 'app-exertions-panel',
  imports: [RollButton],
  template: `
    @if (sharedProblem(); as p) {
      <p class="note">{{ p }}</p>
    }
    <ul class="list">
      @for (e of view().exertions; track e.id) {
        <li class="row">
          <span class="name">{{ e.label }}</span>
          <span class="note"
            >{{ e.cost }} fatigue{{ e.costParts.length > 1 ? ' (' + costText(e) + ')' : ''
            }}{{ hint[e.id] ? ' · ' + hint[e.id] : '' }}</span
          >
          <app-roll-button
            variant="action"
            [text]="e.id === 'block' || e.id === 'shieldBash' ? 'Roll' : 'Use'"
            [label]="e.label"
            [blocked]="e.problem"
            [run]="run(e)"
          />
          @if (e.problem && !sharedProblem()) {
            <span class="note why">{{ e.problem }}</span>
          }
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
    .why {
      flex-basis: 100%;
    }
  `,
})
export class ExertionsPanel {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly view = computed(() => this.store.view()!);
  /** The reason, when every exertion has the same one (Weary, Overloaded): said once. */
  protected readonly sharedProblem = computed(() => {
    const [first, ...rest] = this.view().exertions;
    return first.problem && rest.every((e) => e.problem === first.problem) ? first.problem : null;
  });
  protected readonly costText = (e: ExertionView) => formatParts(e.costParts);
  protected readonly hint: Record<string, string> = {
    sprint: 'doubles your movement this turn',
    leap: 'clears a gap, wall or ledge',
    block: 'reaction: beat the attack roll, take no damage',
    shieldBash: 'in place of an attack',
  };

  protected run(e: ExertionView): () => Promise<RollOutcome | null> {
    return async () => {
      const request = this.request(e);
      const choice = request && (await this.roller.choose(request));
      if (request && !choice) return null;
      const state = this.store.state();
      const view = this.store.view();
      if (!state || !view) return refusal(e.label, 'The sheet is still loading');
      const current = view.exertions.find((x) => x.id === e.id) ?? e;
      const result = spendExertion(state, view, current, current.label);
      const problem = this.store.apply(result);
      if (problem || !('log' in result)) return refusal(e.label, problem ?? '');
      if (request && choice) {
        return this.roller.rollD20({ ...request, note: result.log.text }, choice);
      }
      return {
        title: current.label,
        total: null,
        detail: result.log.text,
        critical: false,
        autoMiss: false,
        note: null,
        followUps: [],
      };
    };
  }

  /** The d20 roll of a Block or a Shield bash; null for exertions that roll nothing. */
  private request(e: ExertionView): D20Request | null {
    const block = this.view().block;
    if (e.id === 'block' && block) {
      return { title: 'Block roll', parts: block.parts, modes: block.modes };
    }
    if (e.id === 'shieldBash' && block?.bash) {
      const bash = block.bash;
      return {
        title: 'Shield bash',
        parts: block.bashHit,
        modes: block.bashModes,
        hit: true,
        damage: [{ label: `Shield bash ${formatParts(bash.parts)}`, formula: bash, onHit: true }],
      };
    }
    return null;
  }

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
