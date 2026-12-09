import { Component, computed, inject, signal } from '@angular/core';
import { usePower } from '../logic/actions';
import { PowerView } from '../logic/derive';
import { SheetStore } from '../sheet-store';

/** Race and birthsign powers with use counters, then traits and class features. */
@Component({
  selector: 'app-features-tab',
  template: `
    @if (view().powers.length) {
      <h3 class="heading">Powers</h3>
      <ul class="list">
        @for (p of view().powers; track p.key) {
          <li class="entry">
            <div class="row">
              <span class="name">{{ p.name }}</span>
              @if (p.uses; as uses) {
                <span class="muted"
                  >{{ p.used }} of {{ uses.max }} used · per {{ uses.recharge }} rest</span
                >
                <button
                  type="button"
                  class="small"
                  [attr.aria-disabled]="p.used >= uses.max ? 'true' : null"
                  (click)="use(p)"
                >
                  Use<span class="visually-hidden"> {{ p.name }}</span>
                </button>
              }
            </div>
            <p class="text">{{ p.text }}</p>
            @if (problems()[p.key]; as problem) {
              <p class="field-error" role="alert">{{ problem }}</p>
            }
          </li>
        }
      </ul>
    }
    <h3 class="heading">Features and traits</h3>
    <ul class="list">
      @for (f of view().features; track $index) {
        <li class="entry">
          <div class="row">
            <span class="name">{{ f.name }}</span>
            <span class="muted">{{ f.source }}{{ f.level ? ' · level ' + f.level : '' }}</span>
          </div>
          <p class="text">{{ f.text }}</p>
        </li>
      }
    </ul>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .heading {
      @include group-heading;
      &:first-child {
        margin-top: 0;
      }
    }
    .list {
      @include plain-list;
    }
    .entry {
      padding: $space-2 0;
    }
    .entry + .entry {
      border-top: 1px solid $color-brass-dark;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .name {
      flex: 1;
      color: $color-heading;
    }
    .muted {
      @include muted-small;
    }
    .text {
      margin: $space-1 0 0;
      white-space: pre-line;
    }
    .small {
      @include small-button;
    }
  `,
})
export class FeaturesTab {
  private readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly problems = signal<Record<string, string | null>>({});

  protected use(power: PowerView): void {
    const state = this.store.state();
    if (!state) return;
    const cantAct = this.view().actProblem;
    const problem = cantAct ?? this.store.apply(usePower(state, power));
    this.problems.update((all) => ({ ...all, [power.key]: problem }));
  }
}

/** Free-text notes, saved with the rest of the sheet (not logged). */
@Component({
  selector: 'app-notes-tab',
  template: `
    <label for="sheet-notes" class="label">Notes</label>
    <textarea
      id="sheet-notes"
      rows="12"
      maxlength="10000"
      [value]="notes()"
      (input)="onInput($event)"
    ></textarea>
    <p class="hint">{{ notes().length }} / 10000</p>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .label {
      display: block;
      margin-bottom: $space-1;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      resize: vertical;
    }
    .hint {
      @include muted-small;
      margin: $space-1 0 0;
      text-align: right;
    }
  `,
})
export class NotesTab {
  private readonly store = inject(SheetStore);
  protected readonly notes = computed(() => this.store.state()?.notes ?? '');

  protected onInput(event: Event): void {
    this.store.setNotes((event.target as HTMLTextAreaElement).value);
  }
}
