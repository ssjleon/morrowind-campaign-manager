import { Component, computed, input } from '@angular/core';
import { EnemyState } from '../models';
import { healthWords } from '../rules/enemy-health';

/**
 * An enemy's Health bar, red (#EE0000), never with numbers: players see it for every enemy
 * in the order, hidden or not, and screen readers get a rough wording ("Badly hurt"), not a
 * number. Dead and unconscious enemies show the mark and an empty bar; at 0 fatigue the mark is
 * "Collapsed" (all that players learn of an enemy's fatigue), unless one of those two applies.
 */
@Component({
  selector: 'app-enemy-bar',
  template: `
    <span class="track" role="img" [attr.aria-label]="label()">
      <span class="fill" [style.width.%]="bar()"></span>
    </span>
    @if (mark()) {
      <span class="mark" [class.dead]="state() === 'dead'" aria-hidden="true">{{ mark() }}</span>
    }
  `,
  styles: `
    @use 'tokens' as *;

    :host {
      display: inline-flex;
      align-items: center;
      gap: $space-2;
      min-width: 0;
    }

    .track {
      display: block;
      flex: 1 1 6rem;
      min-width: 4rem;
      max-width: 10rem;
      height: 0.6rem;
      background: $color-bar-track;
      border: 1px solid $color-brass-dark;
    }

    .fill {
      display: block;
      height: 100%;
      background: $color-enemy-health;
    }

    .mark {
      font-size: $font-size-small;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: $color-text-muted;

      &.dead {
        color: $color-error-text;
      }
    }
  `,
})
export class EnemyBar {
  /** 0-100, a whole percent (the public entry's `bar`). */
  readonly bar = input.required<number>();
  readonly state = input<EnemyState>('alive');
  readonly collapsed = input(false);

  protected readonly label = computed(
    () =>
      `Health: ${healthWords(this.bar(), this.state())}` +
      (this.mark() === 'Collapsed' ? ', collapsed' : ''),
  );
  protected readonly mark = computed(() => {
    const state = this.state();
    if (state === 'dead') return 'Dead';
    if (state === 'unconscious') return 'Unconscious';
    return this.collapsed() ? 'Collapsed' : null;
  });
}
