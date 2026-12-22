import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { cleanJournalText, journalProblem } from '../../campaigns/journal';
import { JOURNAL_TEXT_MAX, JOURNAL_TITLE_MAX, JournalText } from '../../models';

const EMPTY: JournalText = { title: '', text: '', secret: false };

/** Writing or editing one Journal entry. The page saves it and closes the form. */
@Component({
  selector: 'app-journal-form',
  template: `
    <form novalidate (submit)="$event.preventDefault(); submit()">
      <label>
        Title (optional)
        <input
          type="text"
          [attr.maxlength]="titleMax"
          [value]="draft().title"
          (input)="patch({ title: $any($event.target).value })"
        />
      </label>
      <label>
        Text
        <textarea
          rows="6"
          [attr.maxlength]="textMax"
          [value]="draft().text"
          (input)="patch({ text: $any($event.target).value })"
        ></textarea>
      </label>
      @if (isDm()) {
        <label class="tick">
          <input
            type="checkbox"
            [checked]="draft().secret"
            (change)="patch({ secret: $any($event.target).checked })"
          />
          Only me: players can't see it, or that it exists. You can show it to them later.
        </label>
      }
      @if (problem() ?? error(); as p) {
        <p class="error" role="alert">{{ p }}</p>
      }
      <div class="line">
        <button type="submit" class="button-primary" [disabled]="busy()">
          {{ busy() ? 'Saving…' : 'Save' }}
        </button>
        <button type="button" class="button" [disabled]="busy()" (click)="cancelled.emit()">
          Cancel
        </button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    form {
      display: grid;
      gap: $space-3;
      margin: $space-3 0;
    }
    label:not(.tick) {
      display: grid;
      gap: $space-1;
    }
    input[type='text'],
    textarea {
      width: 100%;
    }
    .tick {
      display: flex;
      align-items: center;
      gap: $space-2;
      min-height: $touch-target;
    }
    .tick input {
      flex: none;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
    }
    .error {
      margin: 0;
      color: $color-error-text;
    }
  `,
})
export class JournalForm implements OnInit {
  /** The entry being edited; a new one starts empty. */
  readonly initial = input<JournalText>(EMPTY);
  readonly isDm = input(false);
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly saved = output<JournalText>();
  readonly cancelled = output<void>();

  protected readonly titleMax = JOURNAL_TITLE_MAX;
  protected readonly textMax = JOURNAL_TEXT_MAX;
  /** As it was when the form opened: a live update never replaces what is typed. */
  private readonly original = signal(EMPTY);
  protected readonly draft = signal(EMPTY);
  protected readonly problem = signal<string | null>(null);

  /** Something typed that leaving would lose. */
  readonly dirty = computed(() => {
    const [a, b] = [this.draft(), this.original()];
    return a.title !== b.title || a.text !== b.text || a.secret !== b.secret;
  });

  constructor() {
    // The button that opened the form is gone: keep the keyboard in the form.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => host.querySelector('input')?.focus());
  }

  ngOnInit(): void {
    this.original.set(this.initial());
    this.draft.set(this.initial());
  }

  protected patch(change: Partial<JournalText>): void {
    this.draft.update((d) => ({ ...d, ...change }));
    this.problem.set(null);
  }

  protected submit(): void {
    const problem = journalProblem(this.draft());
    this.problem.set(problem);
    if (!problem) this.saved.emit(cleanJournalText(this.draft()));
  }
}
