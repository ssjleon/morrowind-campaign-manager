import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable, signal } from '@angular/core';
import { FortifyTarget } from '../../../models';
import { EFFECT_SOURCE_MAX } from '../logic/actions';

export interface FortifyRequest {
  source: string;
  target: FortifyTarget;
  amount: number;
}

interface FortifyDialogData {
  targets: { value: FortifyTarget; label: string }[];
  target: FortifyTarget;
  /** Adds the effect; returns a problem to show, or null (the dialog closes). */
  submit: (request: FortifyRequest) => string | null;
}

/**
 * The "Fortify" form: where the effect comes from (e.g. "Fortify Strength potion"), what it
 * raises and by how much. The effect stays until the player removes it.
 */
@Component({
  selector: 'app-fortify-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); save()">
      <h2 id="fortify-title">Add a Fortify effect</h2>
      <p class="hint">It stays until you remove it from Active effects.</p>
      <div class="field">
        <label for="fortify-source">Source</label>
        <input
          id="fortify-source"
          type="text"
          [maxLength]="sourceMax"
          placeholder="e.g. Fortify Strength potion"
          [value]="source()"
          (input)="source.set($any($event.target).value)"
        />
      </div>
      <div class="field">
        <label for="fortify-target">Raises</label>
        <select
          id="fortify-target"
          [value]="target()"
          (change)="target.set($any($event.target).value)"
        >
          @for (t of data.targets; track t.value) {
            <option [value]="t.value" [selected]="t.value === target()">{{ t.label }}</option>
          }
        </select>
      </div>
      <div class="field">
        <label for="fortify-amount">Amount</label>
        <input
          id="fortify-amount"
          type="number"
          inputmode="numeric"
          min="1"
          step="1"
          [value]="amount()"
          (input)="amount.set($any($event.target).value)"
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
export class FortifyDialog {
  protected readonly data = inject<FortifyDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly sourceMax = EFFECT_SOURCE_MAX;
  protected readonly source = signal('');
  protected readonly target = signal<FortifyTarget>(this.data.target);
  protected readonly amount = signal('');
  protected readonly error = signal<string | null>(null);

  protected save(): void {
    const text = String(this.amount()).trim();
    const problem = this.data.submit({
      source: this.source(),
      target: this.target(),
      amount: text === '' ? NaN : Number(text),
    });
    if (problem) this.error.set(problem);
    else this.ref.close();
  }
}

/** Opens the Fortify form (a CDK dialog: focus trapped, Escape cancels). */
@Injectable({ providedIn: 'root' })
export class FortifyDialogService {
  private readonly dialog = inject(Dialog);

  open(data: FortifyDialogData): void {
    this.dialog.open(FortifyDialog, {
      data,
      ariaLabelledBy: 'fortify-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#fortify-source',
    });
  }
}
