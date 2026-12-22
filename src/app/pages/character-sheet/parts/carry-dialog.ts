import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable, signal } from '@angular/core';
import { CarryKind } from '../../../models';
import { DURATION_MAX, EFFECT_SOURCE_MAX } from '../logic/actions';

export interface CarryRequest {
  kind: CarryKind;
  amount: number;
  source: string;
  duration: string;
}

interface CarryDialogData {
  /** Adds the effect; returns a problem to show, or null (the dialog closes). */
  submit: (request: CarryRequest) => string | null;
}

/**
 * The "Feather or Burden" form: which, how many pounds, where it comes from, and optionally
 * how long it lasts (text only). It stays until the player removes it.
 */
@Component({
  selector: 'app-carry-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); save()">
      <h2 id="carry-title">Add Feather or Burden</h2>
      <p class="hint">
        Feather lets you carry more; Burden makes your load count as heavier. It stays until you
        remove it.
      </p>
      <div class="field">
        <label for="carry-kind">Effect</label>
        <select id="carry-kind" (change)="kind.set($any($event.target).value)">
          <option value="burden">Burden (heavier load)</option>
          <option value="feather">Feather (carry more)</option>
        </select>
      </div>
      <div class="field">
        <label for="carry-amount">Amount (lb)</label>
        <input
          id="carry-amount"
          type="number"
          inputmode="numeric"
          min="1"
          step="1"
          [value]="amount()"
          (input)="amount.set($any($event.target).value)"
        />
      </div>
      <div class="field">
        <label for="carry-source">Source</label>
        <input
          id="carry-source"
          type="text"
          [maxLength]="sourceMax"
          placeholder="e.g. Heavy Burden from an enemy"
          [value]="source()"
          (input)="source.set($any($event.target).value)"
        />
      </div>
      <div class="field">
        <label for="carry-duration">Duration (optional)</label>
        <input
          id="carry-duration"
          type="text"
          [maxLength]="durationMax"
          placeholder="e.g. 5 rounds"
          [value]="duration()"
          (input)="duration.set($any($event.target).value)"
        />
      </div>
      @if (error(); as message) {
        <p class="field-error" role="alert">{{ message }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close()">Cancel</button>
        <button type="submit" class="button-primary">Add effect</button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(26rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
    }
    .hint {
      color: $color-text-muted;
    }
    .field {
      display: grid;
      gap: $space-1;
      margin-bottom: $space-4;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
    }
  `,
})
export class CarryDialog {
  protected readonly data = inject<CarryDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly sourceMax = EFFECT_SOURCE_MAX;
  protected readonly durationMax = DURATION_MAX;
  protected readonly kind = signal<CarryKind>('burden');
  protected readonly amount = signal('');
  protected readonly source = signal('');
  protected readonly duration = signal('');
  protected readonly error = signal<string | null>(null);

  protected save(): void {
    const text = String(this.amount()).trim();
    const problem = this.data.submit({
      kind: this.kind(),
      amount: text === '' ? NaN : Number(text),
      source: this.source(),
      duration: this.duration(),
    });
    if (problem) this.error.set(problem);
    else this.ref.close();
  }
}

/** Opens the Feather or Burden form (a CDK dialog: focus trapped, Escape cancels). */
@Injectable({ providedIn: 'root' })
export class CarryDialogService {
  private readonly dialog = inject(Dialog);

  open(data: CarryDialogData): void {
    this.dialog.open(CarryDialog, {
      data,
      ariaLabelledBy: 'carry-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#carry-kind',
    });
  }
}
