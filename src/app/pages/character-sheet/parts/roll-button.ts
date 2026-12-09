import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
  STANDARD_DROPDOWN_BELOW_POSITIONS,
} from '@angular/cdk/overlay';
import { Component, ElementRef, input, signal, viewChild } from '@angular/core';
import { FollowUp, refusal, RollOutcome } from '../roller';

let nextId = 0;

/**
 * A button that rolls (or casts) and shows the result in a small popover next to it:
 * the total, the labelled breakdown, a critical / automatic miss mark, and follow-ups such
 * as "Roll damage". The popover traps focus; Escape, Close or a click outside close it,
 * and focus goes back to the button.
 *
 * When `blocked` is set (e.g. "Collapsed: you can't act"), the button stays focusable
 * (aria-disabled) and clicking it shows the reason instead of rolling.
 */
@Component({
  selector: 'app-roll-button',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, CdkTrapFocus],
  templateUrl: './roll-button.html',
  styleUrl: './roll-button.scss',
})
export class RollButton {
  /** What the button shows: "+5", "1d8 + 2", "Cast". */
  readonly text = input.required<string>();
  /** What it rolls, for screen readers and the popover title: "Athletics check". */
  readonly label = input.required<string>();
  /** Returns what to show; null shows nothing (e.g. the player cancelled a dialog). */
  readonly run = input.required<() => RollOutcome | null | Promise<RollOutcome | null>>();
  readonly blocked = input<string | null>(null);
  /** 'roll' is the compact bonus button; 'action' a normal button (Cast). */
  readonly variant = input<'roll' | 'action'>('roll');

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  protected readonly outcomes = signal<RollOutcome[]>([]);
  private readonly used = signal<ReadonlySet<FollowUp>>(new Set());
  protected readonly busy = signal(false);
  protected readonly titleId = `roll-title-${nextId++}`;

  protected readonly positions: ConnectedPosition[] = STANDARD_DROPDOWN_BELOW_POSITIONS;

  protected async roll(): Promise<void> {
    if (this.busy()) return;
    const blocked = this.blocked();
    if (blocked) {
      this.show(refusal(this.label(), blocked));
      return;
    }
    this.busy.set(true);
    try {
      const outcome = await this.run()();
      if (outcome) this.show(outcome);
    } finally {
      this.busy.set(false);
    }
  }

  private show(outcome: RollOutcome): void {
    this.used.set(new Set());
    this.outcomes.set([outcome]);
  }

  /** Follow-ups of every result so far that haven't been used yet. */
  protected followUps(): FollowUp[] {
    const used = this.used();
    return this.outcomes()
      .flatMap((o) => o.followUps)
      .filter((f) => !used.has(f));
  }

  protected async follow(followUp: FollowUp): Promise<void> {
    this.used.update((set) => new Set([...set, followUp]));
    const outcome = await followUp.run();
    this.outcomes.update((list) => [...list, outcome]);
  }

  protected close(): void {
    if (!this.outcomes().length) return;
    this.outcomes.set([]);
    this.button().nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }
}
