import { Component, computed, inject, input } from '@angular/core';
import { formatParts } from '../../../rules/roll-parts';
import { ExertionView } from '../logic/derive';
import { spendExertion } from '../logic/feature-actions';
import { D20Request, refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

const HINT: Partial<Record<ExertionView['id'], string>> = {
  sprint: 'doubles your movement this turn',
  leap: 'clears a gap, wall or ledge',
  block: 'reaction to a melee hit: equal or beat the attack roll: no damage',
  shieldBash: 'in place of an attack',
};

/**
 * One exertion with its cost and button. A Block or Shield bash asks how to roll, pays its
 * fatigue, then rolls. Used by the Exertions tab and, for Block, by Features > Reactions.
 */
@Component({
  selector: 'app-exertion-row',
  imports: [RollButton],
  template: `
    @let e = exertion();
    <span class="name">{{ e.label }}</span>
    <span class="note">{{ note() }}</span>
    <app-roll-button
      variant="action"
      [text]="e.id === 'block' || e.id === 'shieldBash' ? 'Roll' : 'Use'"
      [label]="e.label"
      [blocked]="e.problem"
      [run]="run"
    />
    @if (e.problem && showProblem()) {
      <span class="note why">{{ e.problem }}</span>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .name {
      flex: 1;
      color: $color-heading;
    }
    .note {
      @include muted-small;
    }
    .why {
      flex-basis: 100%;
    }
  `,
})
export class ExertionRow {
  readonly exertion = input.required<ExertionView>();
  /** False when the list already says the shared reason once. */
  readonly showProblem = input(true);

  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);

  protected readonly note = computed(() => {
    const e = this.exertion();
    const cost = e.costParts.length > 1 ? ` (${formatParts(e.costParts)})` : '';
    const hint = HINT[e.id];
    return `${e.cost} fatigue${cost}${hint ? ' · ' + hint : ''}`;
  });

  protected readonly run = async (): Promise<RollOutcome | null> => {
    const e = this.exertion();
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

  /** The d20 roll of a Block or a Shield bash; null for exertions that roll nothing. */
  private request(e: ExertionView): D20Request | null {
    const block = this.store.view()?.block;
    if (e.id === 'block' && block) {
      return { title: `${e.label} roll`, parts: block.parts, modes: block.modes };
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
}
