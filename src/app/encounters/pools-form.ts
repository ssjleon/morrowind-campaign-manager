import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { bandText, CreaturePools, PoolChange, PoolId } from '../rules/creature-pools';
import { exhaustedProblem } from '../rules/exertions';

/** What came of the last change, shown next to the control that was pressed. */
export interface PoolNote {
  /** The control: 'form:magicka', 'form:fatigue', or a cost button's key. */
  key: string;
  ok: boolean;
  text: string;
}

/**
 * Magicka and fatigue of an enemy (DM screen) or a player's creature (the sheet): the values, the
 * fatigue band, Spend / Restore for each and "Regain N" for the end of its turn (pressed by hand,
 * no turn is counted). The result of every change shows here at once, also of the cost buttons
 * in the stat block. Read only (the DM's copy of a player's sheet or creature): text only.
 */
@Component({
  selector: 'app-pools-form',
  template: `
    @let p = pools();
    @for (row of rows(); track row.id) {
      <div class="pool">
        <span class="value">{{ row.text }}</span>
        @if (row.tracked && !readOnly()) {
          <form novalidate (submit)="$event.preventDefault(); submit('spend', row.id)">
            <label [for]="idPrefix() + '-' + row.id">
              <span class="visually-hidden">{{ row.label }} </span>Amount
            </label>
            <input
              type="number"
              inputmode="numeric"
              min="1"
              max="10000"
              step="1"
              [id]="idPrefix() + '-' + row.id"
              [value]="amounts()[row.id]"
              (input)="type(row.id, $any($event.target).value)"
            />
            <button type="submit" class="small" [disabled]="busy()">
              Spend<span class="visually-hidden"> {{ row.id }} of {{ name() }}</span>
            </button>
            <button
              type="button"
              class="small"
              [disabled]="busy()"
              (click)="submit('restore', row.id)"
            >
              Restore<span class="visually-hidden"> {{ row.id }} of {{ name() }}</span>
            </button>
            @if (row.id === 'fatigue') {
              <button
                type="button"
                class="small"
                title="At the end of its turn: 1 + its Endurance modifier, at least 1"
                [disabled]="busy()"
                (click)="change('fatigue', { kind: 'regain' })"
              >
                Regain {{ p.regain }}<span class="visually-hidden"> fatigue of {{ name() }}</span>
              </button>
            }
          </form>
        }
      </div>
    }
    <p class="note">{{ band() }}</p>
    @if (tired(); as t) {
      <p class="note warn">{{ t }}.</p>
    }
    @if (!readOnly()) {
      <p class="result" role="status">{{ message() }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    :host {
      display: grid;
      gap: $space-2;
    }
    .pool,
    form {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-1 $space-2;
    }
    .pool {
      column-gap: $space-3;
    }
    .value {
      font-variant-numeric: tabular-nums;
    }
    label,
    .result {
      font-size: $font-size-small;
    }
    input {
      width: 5rem;
    }
    .small {
      @include small-button;
    }
    p {
      margin: 0;
    }
    .note {
      @include muted-small;
    }
    .warn {
      color: $color-error-text;
    }
    .result:empty {
      display: none;
    }
  `,
})
export class PoolsForm {
  readonly name = input.required<string>();
  readonly pools = input.required<CreaturePools>();
  readonly readOnly = input(false);
  /** A change is still being written: nothing can be pressed until it has finished. */
  readonly busy = input(false);
  readonly result = input<PoolNote | null>(null);
  /** Unique per place it is shown. */
  readonly idPrefix = input('pools');
  readonly changed = output<{ key: string; change: PoolChange }>();

  protected readonly amounts = signal<Record<PoolId, string>>({ magicka: '', fatigue: '' });
  private readonly problem = signal<string | null>(null);
  protected readonly message = computed(() => this.problem() ?? this.result()?.text ?? '');

  protected readonly rows = computed(() => {
    const { magicka, unlimited, fatigue, band } = this.pools();
    const m = { id: 'magicka' as PoolId, label: 'Magicka' };
    return [
      ...(magicka
        ? [{ ...m, tracked: true, text: `Magicka ${magicka.current} / ${magicka.max}` }]
        : unlimited
          ? [{ ...m, tracked: false, text: `Magicka: ${unlimited}` }]
          : []),
      {
        id: 'fatigue' as PoolId,
        label: 'Fatigue',
        tracked: true,
        text: `Fatigue ${fatigue.current} / ${fatigue.max} · ${band}`,
      },
    ];
  });
  protected readonly band = computed(() => bandText(this.pools()));
  protected readonly tired = computed(() => exhaustedProblem(this.pools().band));

  constructor() {
    // A typed amount that went through is done with; a refused one stays to be corrected.
    effect(() => {
      const r = this.result();
      untracked(() => {
        this.problem.set(null);
        if (r?.ok && r.key.startsWith('form:')) this.type(r.key.slice(5) as PoolId, '');
      });
    });
  }

  protected type(pool: PoolId, text: string): void {
    this.amounts.update((a) => ({ ...a, [pool]: text }));
  }

  protected submit(kind: 'spend' | 'restore', pool: PoolId): void {
    const text = this.amounts()[pool].trim();
    const amount = Number(text);
    if (!text || !Number.isInteger(amount) || amount < 1 || amount > 10000) {
      return this.problem.set('Enter a whole number from 1 to 10000.');
    }
    this.change(pool, { kind, pool, amount });
  }

  protected change(pool: PoolId, change: PoolChange): void {
    this.problem.set(null);
    this.changed.emit({ key: change.kind === 'regain' ? 'regain' : `form:${pool}`, change });
  }
}
