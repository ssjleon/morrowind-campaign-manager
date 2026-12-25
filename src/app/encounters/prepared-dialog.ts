import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BestiaryEntry } from '../campaigns/bestiary';
import {
  addToRows,
  fromDraft,
  PreparedDraft,
  preparedProblems,
  PreparedRow,
  previewNames,
  resizeRow,
  toDraft,
  withColors,
  withSource,
} from '../campaigns/prepared-encounters';
import {
  PREPARED_ENEMIES_MAX,
  PREPARED_NAME_MAX,
  PREPARED_NOTES_MAX,
  PREPARED_ROW_MAX,
  PreparedEncounterData,
} from '../models';
import { ConfirmService } from '../shared/confirm-dialog/confirm-dialog';
import { bestiaryColorClass } from '../shared/bestiary-color';
import { BestiaryPicker } from './bestiary-picker';
import { BestiaryService } from './bestiary.service';
import { RaceSelect } from './race-select';
import { StatBlockDialogService } from './stat-block-dialog';

export interface PreparedDialogOptions {
  /** The encounter to edit, or null for a new one. */
  initial: PreparedEncounterData | null;
  /** Saves; null when saved (the dialog closes), else why not (it stays open). */
  save: (data: PreparedEncounterData) => Promise<string | null>;
}

const same = (a: PreparedDraft, b: PreparedDraft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Creating or editing a prepared encounter: name, DM notes, and enemies from the Bestiary,
 * one row per kind (an NPC template with the race chosen on the row) with how many, and per enemy an optional custom name and whether it
 * starts shown to players. No initiative is stored: it is rolled each time it's loaded.
 * Full screen on phones. Open it through PreparedDialogService.
 */
@Component({
  selector: 'app-prepared-dialog',
  imports: [BestiaryPicker, RaceSelect],
  template: `
    <div class="dialog">
      <h2 id="prepared-title">
        {{ options.initial ? 'Edit ' + options.initial.name : 'New prepared encounter' }}
      </h2>
      <form novalidate (submit)="$event.preventDefault(); save()">
        <label class="field">
          Name
          <input
            id="prepared-name"
            autocomplete="off"
            [attr.maxlength]="nameMax"
            placeholder="e.g. Ambush at the Foyada"
            [value]="draft().name"
            (input)="patch({ name: $any($event.target).value })"
          />
        </label>
        <label class="field">
          DM notes (tactics, loot, terrain; only you see them)
          <textarea
            rows="4"
            [attr.maxlength]="notesMax"
            [value]="draft().notes"
            (input)="patch({ notes: $any($event.target).value })"
          ></textarea>
          <span class="muted">{{ draft().notes.length }} / {{ notesMax }}</span>
        </label>

        <h3>Enemies</h3>
        <p class="muted">
          {{ total() }} of {{ enemiesMax }}. Initiative is rolled each time you load it; hidden
          enemies show to players as "Enemy 2".
        </p>
        @if (!draft().rows.length) {
          <p class="muted">No enemies yet: add them from the Bestiary below.</p>
        }
        @for (row of draft().rows; track $index; let r = $index) {
          <fieldset class="row">
            <legend [class]="colorOf(row.sourceKey)">{{ row.baseName }}</legend>
            <div class="row-head">
              <app-race-select
                [key]="row.sourceKey"
                [of]="row.baseName"
                (keyChange)="setKey(r, $event)"
              />
              <label>
                How many
                <input
                  type="number"
                  inputmode="numeric"
                  min="1"
                  [max]="rowMax"
                  step="1"
                  [value]="row.enemies.length"
                  (change)="setCount(r, $any($event.target))"
                />
              </label>
              @if (bestiary.block(row.sourceKey); as b) {
                <button type="button" class="small" (click)="blocks.open(b)">
                  Stat block<span class="visually-hidden">: {{ row.baseName }}</span>
                </button>
              }
              <button type="button" class="small" (click)="removeRow(r)">
                Remove {{ row.baseName }}
              </button>
            </div>
            <ol class="enemies">
              @for (e of row.enemies; track $index; let i = $index) {
                <li>
                  <label class="name">
                    <span class="visually-hidden">Custom name for {{ preview()[r][i] }}</span>
                    <input
                      autocomplete="off"
                      [attr.maxlength]="nameMax"
                      [placeholder]="preview()[r][i]"
                      [value]="e.name"
                      (input)="setEnemy(r, i, { name: $any($event.target).value })"
                    />
                  </label>
                  <label class="shown">
                    <input
                      type="checkbox"
                      [checked]="e.shown"
                      (change)="setEnemy(r, i, { shown: $any($event.target).checked })"
                    />
                    Shown to players
                  </label>
                </li>
              }
            </ol>
          </fieldset>
        }

        <details class="add" [open]="!draft().rows.length">
          <summary>Add enemies from the Bestiary</summary>
          <app-bestiary-picker actionLabel="Add" (picked)="add($event)" />
        </details>
        <p class="status" role="status">{{ added() }}</p>

        @if (problems().length && tried()) {
          <ul class="problems" role="alert">
            @for (p of problems(); track p) {
              <li>{{ p }}</li>
            }
          </ul>
        }
        @if (saveError(); as e) {
          <p class="problems" role="alert">{{ e }}</p>
        }
        <div class="actions">
          <button type="button" class="button cancel" (click)="cancel()">Cancel</button>
          <button
            type="submit"
            class="button-primary"
            [attr.aria-disabled]="problems().length > 0 || saving()"
          >
            {{ saving() ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </form>
    </div>
  `,
  styleUrl: './prepared-dialog.scss',
  host: { '(keydown.escape)': '$event.preventDefault(); cancel()' },
})
export class PreparedDialog {
  protected readonly options = inject<PreparedDialogOptions>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly confirm = inject(ConfirmService);
  protected readonly bestiary = inject(BestiaryService);
  protected readonly blocks = inject(StatBlockDialogService);
  protected readonly nameMax = PREPARED_NAME_MAX;
  protected readonly notesMax = PREPARED_NOTES_MAX;
  protected readonly enemiesMax = PREPARED_ENEMIES_MAX;
  protected readonly rowMax = PREPARED_ROW_MAX;

  private readonly start = toDraft(this.options.initial);
  protected readonly draft = signal<PreparedDraft>(toDraft(this.options.initial));
  protected readonly problems = computed(() => preparedProblems(this.draft()));
  protected readonly preview = computed(() => previewNames(this.draft().rows));
  protected readonly total = computed(() =>
    this.draft().rows.reduce((sum, r) => sum + r.enemies.length, 0),
  );
  /** Problems show after the first Save (not while the DM is still typing the name). */
  protected readonly tried = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly added = signal('');

  protected colorOf(key: string): string {
    return bestiaryColorClass(
      this.bestiary.entry(key)?.color ?? this.draft().rows.find((r) => r.sourceKey === key)?.color,
    );
  }

  protected patch(change: Partial<PreparedDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  private setRows(rows: PreparedRow[]): void {
    this.patch({ rows });
  }

  protected add(entry: BestiaryEntry): void {
    this.setRows(addToRows(this.draft().rows, entry));
    const row = this.draft().rows.find((r) => r.sourceKey === entry.key)!;
    this.added.set(`Added ${entry.name} (${row.enemies.length} in all).`);
  }

  protected setCount(r: number, input: HTMLInputElement): void {
    const n = Math.round(Number(input.value));
    const count = Number.isFinite(n) ? Math.min(PREPARED_ROW_MAX, Math.max(1, n)) : 1;
    input.value = String(count);
    this.setRows(this.draft().rows.map((row, i) => (i === r ? resizeRow(row, count) : row)));
  }

  /** Another race or sex for the whole row. */
  protected setKey(r: number, key: string): void {
    const source = this.bestiary.entry(key);
    if (!source) return;
    this.setRows(this.draft().rows.map((row, i) => (i === r ? withSource(row, source) : row)));
  }

  protected removeRow(r: number): void {
    const removed = this.draft().rows[r];
    this.setRows(this.draft().rows.filter((_, i) => i !== r));
    this.added.set(`Removed ${removed.baseName}.`);
  }

  protected setEnemy(r: number, i: number, change: Partial<{ name: string; shown: boolean }>) {
    this.setRows(
      this.draft().rows.map((row, ri) =>
        ri !== r
          ? row
          : { ...row, enemies: row.enemies.map((e, ei) => (ei === i ? { ...e, ...change } : e)) },
      ),
    );
  }

  protected async save(): Promise<void> {
    this.tried.set(true);
    if (this.problems().length || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    // Older encounters have no colours saved: they get the Bestiary's now (when it is loaded).
    const rows = withColors(this.draft().rows, (key) => this.bestiary.entry(key)?.color);
    const problem = await this.options.save(fromDraft({ ...this.draft(), rows }));
    this.saving.set(false);
    if (problem) this.saveError.set(problem);
    else this.ref.close(true);
  }

  protected async cancel(): Promise<void> {
    if (this.saving()) return;
    if (
      !same(this.draft(), this.start) &&
      !(await this.confirm.ask({
        title: 'Discard your changes?',
        message: 'What you changed in this encounter will not be saved.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
      }))
    ) {
      return;
    }
    this.ref.close(false);
  }
}

/** Opens the prepared encounter editor; resolves true when it was saved. */
@Injectable({ providedIn: 'root' })
export class PreparedDialogService {
  private readonly dialog = inject(Dialog);

  async edit(options: PreparedDialogOptions): Promise<boolean> {
    const ref = this.dialog.open<boolean, PreparedDialogOptions, PreparedDialog>(PreparedDialog, {
      data: options,
      ariaLabelledBy: 'prepared-title',
      backdropClass: 'app-dialog-backdrop',
      // Escape and the backdrop go through Cancel (it asks when something changed).
      disableClose: true,
      autoFocus: '#prepared-name',
    });
    return (await firstValueFrom(ref.closed)) ?? false;
  }
}
