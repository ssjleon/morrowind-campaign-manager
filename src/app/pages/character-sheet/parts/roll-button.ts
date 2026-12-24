import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
  STANDARD_DROPDOWN_BELOW_POSITIONS,
} from '@angular/cdk/overlay';
import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { SheetStore } from '../sheet-store';
import { refusal, RollOutcome } from '../roller';
import { RollModeDialogService } from './roll-mode-dialog';
import { Resized } from './resized';
import { RollResultDialogService } from './roll-result-dialog';
import { RollResults } from './roll-results';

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
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, CdkTrapFocus, Resized, RollResults],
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
  /**
   * For actions that can use up the item the button belongs to: its row goes, and a popover on
   * it would too, so the result opens in a dialog over the inventory instead.
   */
  readonly resultInDialog = input(false);
  /** The DM's read-only sheet: nothing is rolled or spent (SheetStore.readOnly). */
  protected readonly readOnly = computed(() => this.store?.readOnly() ?? false);
  private readonly store = inject(SheetStore, { optional: true });

  private readonly modeDialog = inject(RollModeDialogService);
  private readonly resultDialog = inject(RollResultDialogService);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');
  /** The result shown in the popover (follow-ups are added by RollResults); null when closed. */
  protected readonly outcome = signal<RollOutcome | null>(null);
  protected readonly busy = signal(false);
  protected readonly titleId = `roll-title-${nextId++}`;

  protected readonly positions: ConnectedPosition[] = STANDARD_DROPDOWN_BELOW_POSITIONS;

  protected async roll(): Promise<void> {
    if (this.busy() || this.readOnly()) return;
    const blocked = this.blocked();
    if (blocked) {
      this.show(refusal(this.label(), blocked));
      return;
    }
    this.busy.set(true);
    // Closing another button's popover moved the focus there; the roll's choice opens next to
    // the focused button and gives the focus back to it.
    const button = this.button()?.nativeElement;
    button?.focus();
    // Found now: afterwards the button may be gone.
    const inventory = button?.closest<HTMLElement>('app-inventory-tab');
    let outcome: RollOutcome | null;
    try {
      outcome = await this.run()();
    } finally {
      this.busy.set(false);
    }
    if (!outcome) return;
    if (!this.resultInDialog()) return this.show(outcome);
    await this.resultDialog.show(outcome, {
      anchor: inventory,
      returnFocus: [button, inventory?.querySelector<HTMLElement>('[role="tabpanel"]')],
    });
  }

  private show(outcome: RollOutcome): void {
    this.outcome.set(outcome);
  }

  /** A click outside closes the result, but not one in the choice of a follow-up roll. */
  protected onOutsideClick(): void {
    if (!this.modeDialog.isOpen()) this.close();
  }

  protected close(): void {
    if (!this.outcome()) return;
    this.outcome.set(null);
    this.button()?.nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }
}
