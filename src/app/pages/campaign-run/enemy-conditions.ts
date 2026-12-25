import { Component, computed, inject, input, signal } from '@angular/core';
import { CONDITION_IDS, ConditionId } from '../../models';
import { EncounterStore } from './encounter-store';

/** Every condition but Collapsed (that comes from fatigue 0, which enemies don't track). */
const ENEMY_CONDITION_IDS = CONDITION_IDS.filter((id) => id !== 'collapsed');

/**
 * An enemy's conditions (the Basic Rules ones characters can have), added and removed by the
 * DM, with an optional source and duration as text (never counted: the DM removes it when it
 * is over). Players see them only while the enemy is revealed. One the stat block's
 * immunities forbid is refused with the reason.
 */
@Component({
  selector: 'app-enemy-conditions',
  template: `
    @let row = this.row();
    @if (row?.health; as h) {
      @if (h.conditions.length) {
        <ul class="badges">
          @for (c of h.conditions; track $index; let i = $index) {
            <li>
              <span class="badge-name">{{ store.conditionName(c.id) }}</span>
              @if (c.duration) {
                <span class="badge-sub">{{ c.duration }}</span>
              }
              @if (c.source) {
                <span class="badge-sub">{{ c.source }}</span>
              }
              <button
                type="button"
                class="small"
                [disabled]="!!store.busy()"
                (click)="remove(i, c.id)"
              >
                Remove<span class="visually-hidden"> {{ store.conditionName(c.id) }}</span>
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="note">No conditions.</p>
      }
      @if (!row!.revealed && h.conditions.length) {
        <p class="note">Hidden enemy: players don't see its conditions.</p>
      }
      <form class="form" novalidate (submit)="$event.preventDefault(); add()">
        <label>
          Condition
          <select [value]="id()" (change)="id.set($any($event.target).value)">
            @for (c of ids; track c) {
              <option [value]="c">{{ store.conditionName(c) }}</option>
            }
          </select>
        </label>
        <label>
          Source (optional)
          <input
            type="text"
            maxlength="60"
            [value]="source()"
            (input)="source.set($any($event.target).value)"
          />
        </label>
        <label>
          Duration (optional)
          <input
            type="text"
            maxlength="60"
            placeholder="e.g. 10 rounds"
            [value]="duration()"
            (input)="duration.set($any($event.target).value)"
          />
        </label>
        <div class="buttons">
          <button type="submit" class="small" [disabled]="!!store.busy()">Add condition</button>
        </div>
        <p class="result" role="status">{{ result() }}</p>
      </form>
    }
  `,
  styleUrl: '../../encounters/enemy-forms.scss',
})
export class EnemyConditions {
  protected readonly store = inject(EncounterStore);
  readonly rowId = input.required<string>();

  protected readonly ids = ENEMY_CONDITION_IDS;
  protected readonly id = signal<ConditionId>('prone');
  protected readonly source = signal('');
  protected readonly duration = signal('');
  protected readonly result = signal('');

  protected readonly row = computed(() => this.store.rows().find((r) => r.id === this.rowId()));

  protected async add(): Promise<void> {
    const ok = await this.store.addCondition(this.rowId(), {
      id: this.id(),
      source: this.source() || null,
      duration: this.duration() || null,
    });
    this.result.set((ok ? this.store.status() : this.store.error()) ?? '');
    if (ok) {
      this.source.set('');
      this.duration.set('');
    }
  }

  protected async remove(index: number, id: ConditionId): Promise<void> {
    const ok = await this.store.removeCondition(this.rowId(), index, id);
    this.result.set((ok ? this.store.status() : this.store.error()) ?? '');
  }
}
