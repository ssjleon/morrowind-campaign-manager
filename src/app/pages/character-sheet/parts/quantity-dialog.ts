import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface QuantityRequest {
  /** "Drop Iron Arrow". */
  title: string;
  /** How many the character owns. */
  max: number;
  /** The smallest number allowed (1). */
  min?: number;
  /** The number it opens with (1). */
  start?: number;
  confirmLabel: string;
  hint?: string;
  /** A line worked out from the number, e.g. the gold a sale brings; `problem` blocks it. */
  result?: (count: number) => { text: string; problem?: boolean };
}

/** Asks how many of a stack: a number from 1 (or `min`) to what is owned, with Max. */
@Component({
  selector: 'app-quantity-dialog',
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); confirm()">
      <h2 id="quantity-title">{{ data.title }}</h2>
      @if (data.hint) {
        <p class="hint">{{ data.hint }}</p>
      }
      <label for="quantity-input">How many ({{ min }}-{{ data.max }})</label>
      <div class="row">
        <input
          id="quantity-input"
          type="number"
          inputmode="numeric"
          [min]="min"
          step="1"
          [max]="data.max"
          [value]="text()"
          [attr.aria-invalid]="!valid()"
          aria-describedby="quantity-status"
          (input)="text.set($any($event.target).value)"
        />
        <button type="button" class="button" (click)="text.set('' + data.max)">Max</button>
      </div>
      <p id="quantity-status" class="status" role="status" [class.field-error]="!ok()">
        {{ status() }}
      </p>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary" [disabled]="!ok()">
          {{ data.confirmLabel }}
        </button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(24rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
      overflow-wrap: anywhere;
    }
    .hint {
      color: $color-text-muted;
    }
    .row,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
    }
    input {
      width: 7rem;
    }
    .status {
      min-height: 1.5em;
      margin: $space-2 0 $space-4;
    }
    .actions {
      justify-content: flex-end;
    }
  `,
})
export class QuantityDialog {
  protected readonly data = inject<QuantityRequest>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<number | null>>(DialogRef);
  protected readonly min = this.data.min ?? 1;
  protected readonly text = signal(String(this.data.start ?? 1));
  private readonly count = computed(() => {
    const text = String(this.text()).trim();
    return text === '' ? NaN : Number(text);
  });
  protected readonly valid = computed(() => {
    const n = this.count();
    return Number.isInteger(n) && n >= this.min && n <= this.data.max;
  });
  private readonly result = computed(() =>
    this.valid() ? (this.data.result?.(this.count()) ?? null) : null,
  );
  protected readonly ok = computed(() => this.valid() && !this.result()?.problem);
  protected readonly status = computed(() =>
    this.valid()
      ? (this.result()?.text ?? '')
      : `Enter a whole number from ${this.min} to ${this.data.max}`,
  );

  protected confirm(): void {
    if (this.ok()) this.ref.close(this.count());
  }
}

/** Opens the picker (a CDK dialog: focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class QuantityDialogService {
  private readonly dialog = inject(Dialog);

  async pick(data: QuantityRequest): Promise<number | null> {
    const ref = this.dialog.open<number | null>(QuantityDialog, {
      data,
      ariaLabelledBy: 'quantity-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#quantity-input',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
