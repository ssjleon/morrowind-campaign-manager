import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { createFlexibleConnectedPositionStrategy } from '@angular/cdk/overlay';
import { Component, computed, inject, Injectable, Injector, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  D20Choice,
  diceNeeded,
  ModeSource,
  ownDiceProblem,
  ROLL_MODE_LABEL,
  ROLL_MODES,
  RollMode,
  suggestMode,
} from '../../../rules/roll-mode';
import { formatBonus } from '../../../rules/roll-parts';

/** The width from which the choice opens next to the button instead of the screen's centre. */
const TABLET_QUERY = '(min-width: 48rem)';

export interface RollModeRequest {
  /** What is rolled: "Athletics check". */
  title: string;
  bonus: number;
  sources: readonly ModeSource[];
  /** A reroll of the player's own dice: the mode stays, only new dice are asked for. */
  fixedMode?: RollMode;
}

/**
 * Asked before every d20 roll: Normal, Advantage or Disadvantage, pre-selected from what the
 * sheet knows with the reason, and optionally the player's own dice. Focus starts on the
 * selected mode, so Enter rolls at once and the arrow keys change it. Escape, Cancel or a
 * click outside cancels: nothing is rolled or spent.
 */
@Component({
  selector: 'app-roll-mode-dialog',
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); roll()">
      <h2 id="roll-mode-title">{{ data.title }} ({{ bonus }})</h2>
      @if (data.fixedMode) {
        <p class="reason">Same roll again: {{ labels[mode()] }}.</p>
      } @else {
        <fieldset [attr.aria-describedby]="suggested.reason ? 'roll-mode-reason' : null">
          <legend class="visually-hidden">How to roll</legend>
          @for (m of modes; track m) {
            <label class="mode" [class.selected]="m === mode()">
              <input
                type="radio"
                name="roll-mode"
                [value]="m"
                [checked]="m === mode()"
                [attr.id]="m === suggested.mode ? 'roll-mode-first' : null"
                (change)="mode.set(m)"
              />
              {{ labels[m] }}
            </label>
          }
        </fieldset>
        @if (suggested.reason; as reason) {
          <p class="reason" id="roll-mode-reason">{{ reason }}.</p>
        }
        <label class="own">
          <input
            type="checkbox"
            [checked]="own()"
            (change)="own.set($any($event.target).checked)"
          />
          Enter my own dice
        </label>
      }
      @if (own()) {
        <div class="dice">
          @for (i of dieIndexes(); track i) {
            <label>
              {{ dieIndexes().length > 1 ? (i === 0 ? 'First d20' : 'Second d20') : 'Your d20' }}
              <input
                class="die"
                type="number"
                inputmode="numeric"
                min="1"
                max="20"
                step="1"
                [attr.id]="data.fixedMode && i === 0 ? 'roll-mode-first' : null"
                [value]="texts()[i]"
                [attr.aria-invalid]="tried() && !!problem() ? 'true' : null"
                [attr.aria-describedby]="tried() && problem() ? 'roll-mode-problem' : null"
                (input)="setText(i, $any($event.target).value)"
              />
            </label>
          }
        </div>
      }
      @if (tried() && problem()) {
        <p class="field-error" id="roll-mode-problem" role="alert">{{ problem() }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary">Roll</button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(24rem, calc(100vw - #{$space-4}));
      max-height: calc(100dvh - #{$space-4});
      overflow-y: auto;
      padding: $space-3 $space-4;
      box-shadow: $shadow-popover;
    }
    h2 {
      margin: 0 0 $space-2;
      font-size: $font-size-base;
    }
    fieldset {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-3;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .mode,
    .own {
      display: flex;
      align-items: center;
      gap: $space-1;
      min-height: $touch-target-compact;
    }
    .mode.selected {
      color: $color-heading;
    }
    .reason {
      @include muted-small;
      margin: $space-1 0;
    }
    .dice {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2 $space-4;
    }
    .die {
      display: block;
      width: 5rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
      margin-top: $space-3;
    }
  `,
})
export class RollModeDialog {
  protected readonly data = inject<RollModeRequest>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<D20Choice | null>>(DialogRef);
  protected readonly modes = ROLL_MODES;
  protected readonly labels = ROLL_MODE_LABEL;
  protected readonly bonus = formatBonus(this.data.bonus);
  protected readonly suggested = suggestMode(this.data.sources);

  protected readonly mode = signal<RollMode>(this.data.fixedMode ?? this.suggested.mode);
  protected readonly own = signal(!!this.data.fixedMode);
  protected readonly texts = signal<readonly string[]>(['', '']);
  /** Errors show once the player has tried to roll. */
  protected readonly tried = signal(false);

  protected readonly dieIndexes = computed(() => (diceNeeded(this.mode()) === 2 ? [0, 1] : [0]));
  private readonly dice = computed(() =>
    this.dieIndexes().map((i) => {
      const text = this.texts()[i].trim();
      return text === '' ? null : Number(text);
    }),
  );
  protected readonly problem = computed(() =>
    this.own() ? ownDiceProblem(this.mode(), this.dice()) : null,
  );

  protected setText(index: number, text: string): void {
    this.texts.update((all) => all.map((t, i) => (i === index ? text : t)));
  }

  protected roll(): void {
    if (this.problem()) {
      this.tried.set(true);
      return;
    }
    const mode = this.mode();
    this.ref.close(this.own() ? { mode, dice: this.dice() as number[] } : { mode });
  }
}

/** Opens the choice; null when the player cancels. */
@Injectable({ providedIn: 'root' })
export class RollModeDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  private readonly open = signal(false);
  /** While it is open, clicks in it must not close the roll popover underneath. */
  readonly isOpen = this.open.asReadonly();

  async ask(data: RollModeRequest): Promise<D20Choice | null> {
    const wide =
      typeof window !== 'undefined' &&
      !!window.matchMedia &&
      window.matchMedia(TABLET_QUERY).matches;
    // The button just pressed (roll buttons focus themselves first).
    const active = document.activeElement;
    const anchor = wide && active && active !== document.body ? active : null;
    this.open.set(true);
    try {
      const ref = this.dialog.open<D20Choice | null>(RollModeDialog, {
        data,
        ariaLabelledBy: 'roll-mode-title',
        autoFocus: '#roll-mode-first',
        backdropClass: anchor ? 'cdk-overlay-transparent-backdrop' : 'app-dialog-backdrop',
        ...(anchor
          ? {
              positionStrategy: createFlexibleConnectedPositionStrategy(this.injector, anchor)
                .withPositions([
                  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
                  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
                  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
                  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom' },
                ])
                .withPush(true)
                .withViewportMargin(8),
            }
          : {}),
      });
      return (await firstValueFrom(ref.closed)) ?? null;
    } finally {
      this.open.set(false);
    }
  }
}
