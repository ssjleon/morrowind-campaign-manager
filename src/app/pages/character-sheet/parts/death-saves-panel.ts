import { Component, computed, ElementRef, inject } from '@angular/core';
import { DEATH_SAVES_NEEDED, deathSaveStatus, MASSIVE_DAMAGE } from '../../../rules/death-saves';
import { Panel } from '../../../shared/panel/panel';
import { tickDeathSaves } from '../logic/actions';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollResultDialogService } from './roll-result-dialog';

type Row = 'successes' | 'failures';

/**
 * Death saves (Basic Rules, "Dropping to 0 Health"), shown only at 0 Health: three boxes
 * each way, ticked by hand or by the roll. Stable and Dead are only said, nothing locks.
 */
@Component({
  selector: 'app-death-saves-panel',
  imports: [Panel],
  template: `
    @if (shown()) {
      <app-panel heading="Death Saves" collapseKey="death-saves">
        <div class="row">
          @for (row of rows; track row.id) {
            <fieldset>
              <legend>{{ row.label }}</legend>
              @for (n of boxes; track n) {
                <input
                  type="checkbox"
                  [attr.aria-label]="row.one + ' ' + n"
                  [checked]="saves()[row.id] >= n"
                  [disabled]="store.readOnly()"
                  (change)="tick(row.id, n, $any($event.target).checked)"
                />
              }
            </fieldset>
          }
          @if (!store.readOnly()) {
            <button
              type="button"
              class="button"
              [attr.aria-disabled]="status() !== 'dying'"
              aria-describedby="death-save-status"
              (click)="roll($event)"
            >
              Roll death save
            </button>
          }
        </div>
        <p id="death-save-status" class="status" role="status">
          @switch (status()) {
            @case ('stable') {
              <strong class="stable">Stable.</strong> Unconscious, no more death saves. You wake
              with 1 Health after 1d4 hours: use Restore then.
            }
            @case ('dead') {
              <strong class="dead">Dead.</strong> You and the DM decide what happens now.
            }
            @default {
              Roll at the start of each of your turns: 10 or higher is a success.
            }
          }
        </p>
        @if (saves().massive) {
          <p class="massive">{{ massive }}</p>
        }
      </app-panel>
    }
  `,
  styles: `
    @use 'tokens' as *;
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2 $space-6;
      align-items: center;
    }
    fieldset {
      display: flex;
      gap: $space-2;
      align-items: center;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      float: left;
      min-width: 5.5rem;
      padding: 0;
      font-family: $font-heading;
      color: $color-heading;
    }
    input {
      width: 1.75rem;
      height: 1.75rem;
      margin: 0;
    }
    [aria-disabled='true'] {
      cursor: not-allowed;
      opacity: 0.6;
    }
    .status,
    .massive {
      margin: $space-2 0 0;
    }
    .stable {
      color: $color-success-text;
    }
    .dead {
      color: $color-error-text;
    }
    .massive {
      padding: $space-2 $space-3;
      border: 1px solid $color-error-border;
      background: $color-error-bg;
      color: $color-error-text;
    }
  `,
  // No empty grid row on the sheet above 0 Health.
  host: { '[style.display]': "shown() ? 'block' : 'none'" },
})
export class DeathSavesPanel {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly results = inject(RollResultDialogService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly massive = MASSIVE_DAMAGE;
  protected readonly rows: { id: Row; label: string; one: string }[] = [
    { id: 'successes', label: 'Successes', one: 'Success' },
    { id: 'failures', label: 'Failures', one: 'Failure' },
  ];
  protected readonly boxes = Array.from({ length: DEATH_SAVES_NEEDED }, (_, i) => i + 1);
  protected readonly shown = computed(() => this.store.view()?.pools.health.current === 0);
  protected readonly saves = computed(() => this.store.state()!.deathSaves);
  protected readonly status = computed(() => deathSaveStatus(this.saves()));

  /** Ticking a box ticks the ones before it; unticking it unticks the ones after it. */
  protected tick(row: Row, n: number, checked: boolean): void {
    const state = this.store.state()!;
    this.store.apply(tickDeathSaves(state, this.store.view()!, row, checked ? n : n - 1));
  }

  protected roll(event: Event): void {
    if (this.status() !== 'dying') return;
    // A natural 20 changes Health.
    const unknown = this.store.equipmentProblem();
    if (unknown) return this.store.notice.set(unknown);
    // A dialog, not a popover: a natural 20 takes this panel and its button away.
    const sheet = this.host.nativeElement.closest('.sheet');
    void this.results.show(this.roller.rollDeathSave(), {
      returnFocus: [
        event.currentTarget as HTMLElement,
        sheet?.querySelector<HTMLElement>('app-resources-panel input[type="number"]'),
        sheet?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'),
      ],
    });
  }
}
