import { Component, computed, inject, signal } from '@angular/core';
import { Shout } from '../../../models';
import { SHOUT_WORD_LEVELS } from '../../../rules/levels';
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
          @for (pick of f.picks; track $index) {
            <p class="pick">Your pick: {{ pick }}</p>
          }
        </li>
      }
    </ul>
    @if (view().shouts.length) {
      <h3 class="heading">Shouts</h3>
      <p class="muted">
        You can speak up to {{ view().levels.shoutWords }}
        {{ view().levels.shoutWords === 1 ? 'word' : 'words' }} of power.
      </p>
      <ul class="list">
        @for (s of view().shouts; track s.shout.id) {
          <li class="entry">
            <div class="row">
              <span class="name">{{ s.shout.name }}</span>
              <span class="muted"
                >{{ s.shout.words }} · {{ s.shout.category
                }}{{ s.shout.save !== '—' ? ' · ' + s.shout.save + ' save' : '' }}</span
              >
            </div>
            <dl class="words">
              @for (w of words(s.shout); track w.label) {
                <div>
                  <dt>
                    {{ w.label }}
                    @if (w.count > view().levels.shoutWords) {
                      <span class="muted">(level {{ w.from }})</span>
                    }
                  </dt>
                  <dd>{{ w.text }}</dd>
                </div>
              }
            </dl>
            @if (s.shout.note) {
              <p class="muted">{{ s.shout.note }}</p>
            }
          </li>
        }
      </ul>
    }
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
    .pick {
      margin: $space-1 0 0;
      color: $color-heading;
    }
    .words {
      margin: $space-1 0 0;
      div {
        display: flex;
        gap: $space-2;
      }
      dt {
        flex: 0 0 5.5rem;
        color: $color-heading;
      }
      dd {
        margin: 0;
      }
    }
  `,
})
export class FeaturesTab {
  private readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly problems = signal<Record<string, string | null>>({});

  /** The three word counts, with the level each can first be spoken at. */
  protected words(shout: Shout): { label: string; count: number; from: number; text: string }[] {
    const [one, two, three] = SHOUT_WORD_LEVELS;
    return [
      { label: 'One word', count: 1, from: one, text: shout.effects.oneWord },
      { label: 'Two words', count: 2, from: two, text: shout.effects.twoWords },
      { label: 'Three words', count: 3, from: three, text: shout.effects.threeWords },
    ];
  }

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
