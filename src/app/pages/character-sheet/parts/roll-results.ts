import {
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import type { SaveQuestion } from '../control-actions';
import { FollowUp, RollOutcome } from '../roller';

/**
 * What a roll shows: each result (headline, total, breakdown, note) and the follow-ups not
 * used yet (e.g. "Roll damage"), then Close. A follow-up's result is added below. Used in
 * the roll button's popover and in the result dialog (roll-result-dialog.ts).
 */
@Component({
  selector: 'app-roll-results',
  templateUrl: './roll-results.html',
  styleUrl: './roll-results.scss',
})
export class RollResults {
  /** The first result; a new one starts over. */
  readonly outcome = input.required<RollOutcome>();
  /** The id of the first title, for the surrounding dialog's aria-labelledby. */
  readonly titleId = input.required<string>();
  /** 'assertive' (role="alert") for results that appear away from the button pressed. */
  readonly announce = input<'polite' | 'assertive'>('polite');
  readonly closed = output<void>();

  /** `linkedSignal`: starts again from the input whenever a new first result comes in. */
  protected readonly outcomes = linkedSignal<RollOutcome[]>(() => [this.outcome()]);
  private readonly used = linkedSignal<RollOutcome, ReadonlySet<FollowUp>>({
    source: this.outcome,
    computation: () => new Set(),
  });

  /** Follow-ups of every result so far that haven't been used yet. */
  protected readonly followUps = computed(() => {
    const used = this.used();
    return this.outcomes()
      .flatMap((o) => o.followUps)
      .filter((f) => !used.has(f));
  });

  /** Save questions of these results not answered yet (closing the result keeps them open). */
  protected readonly questions = computed(() =>
    this.outcomes()
      .flatMap((o) => o.questions ?? [])
      .filter((q) => q.isOpen()),
  );
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('close');

  protected async yes(question: SaveQuestion): Promise<void> {
    await question.yes();
    // Answered: its focused button goes.
    if (!question.isOpen()) this.closeButton().nativeElement.focus();
  }

  protected no(question: SaveQuestion): void {
    question.no();
    this.closeButton().nativeElement.focus();
  }

  /** One follow-up at a time, so a second press can't pay for it twice. */
  private busy = false;

  protected async follow(followUp: FollowUp): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const outcome = await followUp.run();
      // Cancelled: the button stays.
      if (!outcome) return;
      this.used.update((set) => new Set([...set, followUp]));
      this.outcomes.update((list) => [...list, outcome]);
    } finally {
      this.busy = false;
    }
  }
}
