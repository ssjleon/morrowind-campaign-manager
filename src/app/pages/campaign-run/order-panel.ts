import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, inject, signal } from '@angular/core';
import { initiativeProblem } from '../../campaigns/encounter-actions';
import { INITIATIVE_MAX, INITIATIVE_MIN } from '../../models';
import { EncounterStore, OrderRow } from './encounter-store';

/**
 * The encounter's initiative ORDER on the DM screen: highest first, never a current turn or
 * a round (CLAUDE.md). Drag a row by its handle, or use Move up / Move down; "Sort by
 * initiative" sorts by number (ties keep their order). Each row: Edit (number, name),
 * Re-roll (enemies), the Reveal switch (enemies) and Remove.
 */
@Component({
  selector: 'app-order-panel',
  imports: [CdkDropList, CdkDrag, CdkDragHandle],
  template: `
    @let rows = store.rows();
    <div class="tools">
      <p class="hint" id="order-hint">
        Highest first. Turns and rounds are kept at the table. Drag a row by its handle, or use Move
        up and Move down.
      </p>
      <button
        type="button"
        class="button"
        [disabled]="rows.length < 2 || !!store.busy()"
        (click)="store.sort()"
      >
        Sort by initiative
      </button>
    </div>
    @if (rows.length) {
      <ol
        class="order"
        cdkDropList
        aria-describedby="order-hint"
        [cdkDropListDisabled]="!!store.busy()"
        (cdkDropListDropped)="drop($event)"
      >
        @for (row of rows; track row.id; let i = $index; let last = $last) {
          <li class="row" cdkDrag [cdkDragData]="row" [class.enemy]="row.kind === 'enemy'">
            <span class="handle" cdkDragHandle aria-hidden="true" title="Drag to reorder">⠿</span>
            <span class="value" [attr.aria-label]="'Initiative ' + row.value">{{ row.value }}</span>
            <div class="who">
              <span class="name">{{ row.name }}</span>
              <span class="sub">
                @if (row.kind === 'enemy') {
                  {{ row.subtitle }} · players see
                  <strong>{{ row.revealed ? row.name : row.publicName }}</strong>
                } @else {
                  {{ row.subtitle
                  }}{{ row.dmSet ? ' · number set by you' : ' · rolled by the player' }}
                  @if (row.departed) {
                    · <span class="warn">left the campaign</span>
                  }
                }
              </span>
            </div>
            <div class="actions">
              <button
                type="button"
                class="small"
                [disabled]="i === 0 || !!store.busy()"
                (click)="store.move(row.id, i - 1)"
              >
                Move up<span class="visually-hidden"> {{ row.name }}</span>
              </button>
              <button
                type="button"
                class="small"
                [disabled]="last || !!store.busy()"
                (click)="store.move(row.id, i + 1)"
              >
                Move down<span class="visually-hidden"> {{ row.name }}</span>
              </button>
              @if (row.kind === 'enemy') {
                <label class="reveal">
                  <input
                    type="checkbox"
                    [checked]="row.revealed"
                    [disabled]="!!store.busy()"
                    (change)="store.reveal(row.id, $any($event.target).checked)"
                  />
                  Shown to players<span class="visually-hidden">: {{ row.name }}</span>
                </label>
                <button
                  type="button"
                  class="small"
                  [disabled]="!row.canReroll || !!store.busy()"
                  (click)="store.reroll(row.id)"
                >
                  Re-roll<span class="visually-hidden"> {{ row.name }}</span>
                </button>
              }
              <button
                type="button"
                class="small"
                [attr.aria-expanded]="editing() === row.id"
                (click)="toggleEdit(row)"
              >
                Edit<span class="visually-hidden"> {{ row.name }}</span>
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!!store.busy()"
                (click)="store.remove(row)"
              >
                Remove<span class="visually-hidden"> {{ row.name }}</span>
              </button>
            </div>
            @if (editing() === row.id) {
              <form class="edit" novalidate (submit)="$event.preventDefault(); save(row)">
                <label>
                  Initiative
                  <input
                    type="number"
                    inputmode="numeric"
                    [min]="min"
                    [max]="max"
                    step="1"
                    [value]="draftValue()"
                    (input)="draftValue.set($any($event.target).value)"
                  />
                </label>
                <label>
                  Name
                  <input
                    type="text"
                    maxlength="60"
                    [value]="draftName()"
                    (input)="draftName.set($any($event.target).value)"
                  />
                </label>
                <button type="submit" class="small" [disabled]="!!store.busy()">Save</button>
                <button type="button" class="small" (click)="editing.set(null)">Cancel</button>
                @if (editProblem(); as p) {
                  <p class="problem" role="alert">{{ p }}</p>
                }
                @if (row.kind === 'character' && !row.dmSet) {
                  <p class="note">
                    A new number counts as set by you: the player can't replace it until you remove
                    the entry.
                  </p>
                }
              </form>
            }
          </li>
        }
      </ol>
    } @else {
      <p class="empty">
        Nobody is in the order yet. Add enemies, type a player's number, or let players roll on
        their sheets.
      </p>
    }
  `,
  styleUrl: './order-panel.scss',
})
export class OrderPanel {
  protected readonly store = inject(EncounterStore);
  protected readonly min = INITIATIVE_MIN;
  protected readonly max = INITIATIVE_MAX;

  protected readonly editing = signal<string | null>(null);
  protected readonly draftValue = signal('');
  protected readonly draftName = signal('');
  protected readonly editProblem = signal<string | null>(null);

  protected drop(event: CdkDragDrop<unknown, unknown, OrderRow>): void {
    if (event.previousIndex === event.currentIndex) return;
    void this.store.move(event.item.data.id, event.currentIndex);
  }

  protected toggleEdit(row: OrderRow): void {
    if (this.editing() === row.id) return this.editing.set(null);
    this.editing.set(row.id);
    this.draftValue.set(String(row.value));
    this.draftName.set(row.name);
    this.editProblem.set(null);
  }

  protected async save(row: OrderRow): Promise<void> {
    const text = this.draftValue().trim();
    const value = text === '' ? null : Number(text);
    const problem = initiativeProblem(value);
    const name = this.draftName().trim();
    if (problem) return this.editProblem.set(problem);
    if (!name || name.length > 60)
      return this.editProblem.set('Enter a name of 1 to 60 characters.');
    this.editProblem.set(null);
    const edit = {
      ...(value !== row.value && { value: value! }),
      ...(name !== row.name && { name }),
    };
    if (!Object.keys(edit).length) return this.editing.set(null);
    if (await this.store.edit(row.id, edit)) this.editing.set(null);
  }
}
