import { Component, effect, ElementRef, input, output, viewChild } from '@angular/core';

/** What a typed number means: empty is null ("none") when optional, else NaN (missing). */
export function parseNumber(text: string, optional: boolean): number | null {
  const trimmed = text.trim();
  return trimmed === '' ? (optional ? null : NaN) : Number(trimmed);
}

/**
 * A labelled number. Empty means "none" when optional, or "still missing" (NaN). What is
 * being typed is never rewritten: a half-typed "-" reads as empty and would vanish otherwise.
 */
@Component({
  selector: 'app-number-field',
  template: `
    <label>
      {{ label() }}
      <input
        #field
        type="number"
        [min]="min()"
        [max]="max()"
        [step]="step()"
        [placeholder]="optional() ? 'none' : ''"
        (input)="typed(field.value)"
      />
    </label>
    @if (hint(); as h) {
      <span class="hint">{{ h }}</span>
    }
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
      min-width: 0;
    }
    label {
      margin: 0;
    }
    .hint {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
  `,
})
export class NumberField {
  readonly label = input.required<string>();
  readonly value = input.required<number | null>();
  readonly optional = input(false);
  readonly min = input<number | null>(null);
  readonly max = input<number | null>(null);
  readonly step = input<number | 'any'>(1);
  readonly hint = input('');
  readonly valueChange = output<number | null>();
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    effect(() => {
      const value = this.value();
      const el = this.field().nativeElement;
      if (Object.is(parseNumber(el.value, this.optional()), value)) return;
      el.value = value === null || Number.isNaN(value) ? '' : String(value);
    });
  }

  protected typed(text: string): void {
    this.valueChange.emit(parseNumber(text, this.optional()));
  }
}
