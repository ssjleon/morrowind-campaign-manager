import { Component, computed, input, output } from '@angular/core';

export type Choice = string | { value: string; label: string; disabled?: boolean };

/** A labelled select; `none` adds an empty option ('' when picked). */
@Component({
  selector: 'app-select-field',
  template: `
    <label>
      {{ label() }}
      <select #field (change)="valueChange.emit(field.value)">
        @if (none(); as n) {
          <option value="" [selected]="!value()">{{ n }}</option>
        }
        @for (o of options(); track o.value) {
          <option [value]="o.value" [selected]="o.value === value()" [disabled]="!!o.disabled">
            {{ o.label }}
          </option>
        }
      </select>
    </label>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    label {
      margin: 0;
    }
  `,
})
export class SelectField {
  readonly label = input.required<string>();
  /** null counts as '' (the empty option). */
  readonly value = input.required<string | null>();
  readonly choices = input.required<readonly Choice[]>();
  /** The empty option's text: "None", "Pick a spell". Without it there is no empty option. */
  readonly none = input('');
  readonly valueChange = output<string>();

  protected readonly options = computed(() => {
    const list = this.choices().map((c) => (typeof c === 'string' ? { value: c, label: c } : c));
    const value = this.value();
    // A copied value that isn't one of the choices still shows, instead of another one.
    return value && !list.some((o) => o.value === value)
      ? [...list, { value, label: value }]
      : (list as { value: string; label: string; disabled?: boolean }[]);
  });
}
