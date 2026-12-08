import { Component, input, signal } from '@angular/core';

/** A button next to the amount field: runs with the typed number, returns a problem or null. */
export interface AmountAction {
  label: string;
  run: (amount: number) => string | null;
}

let nextId = 0;

/**
 * A number field with buttons such as "Damage" and "Restore". The typed amount is passed
 * to the clicked button's action; a problem (e.g. "Health is already full") is shown under
 * the field, and the field is cleared after a change. Enter runs the first button.
 */
@Component({
  selector: 'app-amount-control',
  template: `
    <div class="row">
      <label class="visually-hidden" [for]="fieldId">{{ label() }}: amount</label>
      <input
        [id]="fieldId"
        type="number"
        inputmode="numeric"
        min="1"
        step="1"
        placeholder="0"
        [value]="text()"
        (input)="onInput($event)"
        (keydown.enter)="run(actions()[0])"
        [attr.aria-invalid]="error() ? 'true' : null"
        [attr.aria-describedby]="error() ? errorId : null"
      />
      @for (action of actions(); track action.label) {
        <button type="button" class="small" (click)="run(action)">
          {{ action.label }}<span class="visually-hidden"> {{ label() }}</span>
        </button>
      }
    </div>
    @if (error(); as message) {
      <p class="field-error" [id]="errorId" role="alert">{{ message }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
    input {
      width: 4.5rem;
      min-height: $touch-target-compact;
      padding: 0 $space-2;
    }
    .small {
      @include small-button;
    }
  `,
})
export class AmountControl {
  /** What the amount is for, e.g. "Health" (for screen readers). */
  readonly label = input.required<string>();
  readonly actions = input.required<AmountAction[]>();

  protected readonly fieldId = `amount-${nextId++}`;
  protected readonly errorId = `${this.fieldId}-error`;
  protected readonly text = signal('');
  protected readonly error = signal<string | null>(null);

  protected onInput(event: Event): void {
    this.text.set((event.target as HTMLInputElement).value);
    this.error.set(null);
  }

  protected run(action: AmountAction): void {
    const amount = this.text().trim() === '' ? NaN : Number(this.text());
    const problem = action.run(amount);
    this.error.set(problem);
    if (!problem) this.text.set('');
  }
}
