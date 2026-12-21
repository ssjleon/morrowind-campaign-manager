import { Component, input, model } from '@angular/core';

/**
 * The "Effect" search for ingredients (Armory, Inventory's Ingredients tab, Brew dialog):
 * a text field with suggestions and the note that only known effects are searched. The
 * suggestions must be known effects only (effectSuggestions in rules/alchemy.ts), so the
 * list can't reveal a "???".
 */
@Component({
  selector: 'app-effect-search',
  template: `
    <label [for]="id()">Effect</label>
    <input
      [id]="id()"
      type="search"
      placeholder="e.g. Restore Health"
      autocomplete="off"
      [attr.list]="id() + '-list'"
      [attr.aria-describedby]="id() + '-note'"
      [value]="value()"
      (input)="value.set($any($event.target).value)"
    />
    <datalist [id]="id() + '-list'">
      @for (s of suggestions(); track s) {
        <option [value]="s"></option>
      }
    </datalist>
    <small [id]="id() + '-note'" class="note">{{ note() }}</small>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: grid;
      gap: 0.125rem;
      font-size: $font-size-small;
    }
    .note {
      color: $color-text-muted;
    }
  `,
})
export class EffectSearch {
  /** The input's id; the list and the note use it as a prefix. */
  readonly id = input.required<string>();
  readonly value = model('');
  readonly suggestions = input<readonly string[]>([]);
  readonly note = input('Only effects you know are searched');
}
