import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { createFlexibleConnectedPositionStrategy } from '@angular/cdk/overlay';
import { Component, computed, inject, Injectable, Injector, signal } from '@angular/core';
import {
  CUSTOM_DICE,
  CustomRoll,
  customRoll,
  customRollProblem,
  MAX_CUSTOM_DICE,
  MAX_CUSTOM_MODIFIER,
} from '../../../rules/custom-roll';
import { DiceExpression, formatDice } from '../../../rules/dice-expression';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { SheetStore } from '../sheet-store';
import { DieIcon } from './die-icon';

/** The width from which the roller opens under its button instead of the screen's centre. */
const TABLET_QUERY = '(min-width: 48rem)';
/** How many rolls the popup keeps. */
const HISTORY = 10;

/**
 * Custom rolls, provided by the page: the last ones stay for this visit. A roll only writes
 * a journal line; the play state never changes.
 */
@Injectable()
export class DiceRoller {
  private readonly store = inject(SheetStore);
  private readonly random = inject(DICE_RANDOM);
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  private nextId = 0;
  /** Newest first. */
  readonly rolls = signal<(CustomRoll & { id: number })[]>([]);

  roll(request: DiceExpression): void {
    const roll = { ...customRoll(request, this.random), id: ++this.nextId };
    this.rolls.update((all) => [roll, ...all].slice(0, HISTORY));
    void this.store.writeLog({
      kind: 'roll',
      text: `Custom roll: ${roll.text}`,
      detail: null,
      flag: null,
    });
  }

  open(button: HTMLElement): void {
    if (this.store.readOnly()) return;
    const wide = typeof window !== 'undefined' && !!window.matchMedia?.(TABLET_QUERY).matches;
    this.dialog.open<void>(DiceRollerDialog, {
      data: this,
      ariaLabelledBy: 'dice-roller-title',
      autoFocus: '.die[aria-pressed="true"]',
      restoreFocus: button,
      backdropClass: wide ? 'cdk-overlay-transparent-backdrop' : 'app-dialog-backdrop',
      ...(wide
        ? {
            positionStrategy: createFlexibleConnectedPositionStrategy(this.injector, button)
              .withPositions([
                {
                  originX: 'start',
                  originY: 'bottom',
                  overlayX: 'start',
                  overlayY: 'top',
                  offsetY: 10,
                  panelClass: 'dice-pointer-start',
                },
                {
                  originX: 'end',
                  originY: 'bottom',
                  overlayX: 'end',
                  overlayY: 'top',
                  offsetY: 10,
                  panelClass: 'dice-pointer-end',
                },
              ])
              .withFlexibleDimensions(false)
              .withPush(true)
              .withViewportMargin(8),
          }
        : {}),
    });
  }
}

/**
 * The dice roller's popup: the last rolls, the dice (pressing the chosen one again adds one
 * more), how many, a modifier, Reset and Roll. It stays open after a roll; Escape, Close or
 * a click outside closes it.
 */
@Component({
  selector: 'app-dice-roller-dialog',
  imports: [DieIcon],
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); roll()">
      <div class="title">
        <h2 id="dice-roller-title">Roll dice</h2>
        <button type="button" class="small" (click)="ref.close()">Close</button>
      </div>

      <div class="latest" aria-live="polite" aria-atomic="true">
        @if (latest(); as r) {
          <p class="total">
            <span class="visually-hidden">{{ r.formula }}: </span>{{ r.total }}
          </p>
          <p class="detail">{{ r.text }}</p>
        }
      </div>
      @if (earlier().length) {
        <h3>Earlier rolls</h3>
        <ol class="history" tabindex="0" aria-label="Earlier rolls">
          @for (r of earlier(); track r.id) {
            <li>{{ r.text }}</li>
          }
        </ol>
      }

      <div class="dice" role="group" aria-label="Die">
        @for (d of dice; track d) {
          <button
            type="button"
            class="die"
            [attr.aria-pressed]="d === sides()"
            [title]="d === sides() ? 'Press again for one more' : ''"
            (click)="pick(d)"
          >
            <app-die-icon [sides]="d" />
            <span>{{ d === sides() && count() > 1 ? count() : '' }}d{{ d }}</span>
          </button>
        }
      </div>

      <div class="fields">
        <label>
          How many
          <input
            class="count"
            type="number"
            inputmode="numeric"
            min="1"
            [max]="maxDice"
            step="1"
            [value]="countText()"
            [attr.aria-invalid]="problem() ? 'true' : null"
            aria-describedby="dice-roller-problem"
            (input)="countText.set($any($event.target).value)"
          />
        </label>
        <label>
          Modifier (+/–)
          <input
            class="modifier"
            type="number"
            [min]="-maxModifier"
            [max]="maxModifier"
            step="1"
            placeholder="0"
            [value]="modifierText()"
            [attr.aria-invalid]="problem() ? 'true' : null"
            aria-describedby="dice-roller-problem"
            (input)="onModifier($event)"
          />
        </label>
      </div>
      <p id="dice-roller-problem" class="field-error" role="status">{{ problem() }}</p>

      <div class="actions">
        <button type="button" class="button" (click)="reset()">Reset</button>
        <button type="submit" class="button-primary" [attr.aria-disabled]="!!problem()">
          Roll {{ problem() ? '' : formula() }}
        </button>
      </div>
      <div class="footer">
        <span>Rolls go to the Journal</span>
        <button type="button" class="small" (click)="roller.rolls.set([])">Clear rolls</button>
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
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-4;
      box-shadow: $shadow-popover;
    }
    .title,
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: $space-2;
    }
    h2,
    h3 {
      margin: 0;
    }
    h3 {
      font-size: $font-size-small;
    }
    .latest p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .total {
      font-family: $font-heading;
      font-size: 2rem;
      color: $color-heading;
    }
    .history {
      @include plain-list;
      @include muted-small;
      max-height: 6rem;
      position: relative;
      overflow-y: auto;
      overflow-wrap: anywhere;
      &:focus-visible {
        @include focus-ring;
      }
    }
    // Four dice, then three centred below them.
    .dice {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: $space-2;
      margin: $space-3 0;
    }
    .die {
      @include button;
      display: grid;
      flex: 0 0 calc((100% - 3 * #{$space-2}) / 4);
      justify-items: center;
      gap: $space-1;
      min-width: 0;
      padding: $space-2 0;
      &[aria-pressed='true'] {
        border-color: $color-brass-light;
        background: $color-highlight;
        color: $color-text;
      }
    }
    .fields,
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: $space-2;
    }
    input {
      display: block;
      width: 100%;
    }
    .field-error {
      min-height: 1.5em;
      margin: $space-1 0;
    }
    .footer {
      @include muted-small;
      margin-top: $space-3;
    }
    [aria-disabled='true'] {
      cursor: not-allowed;
      opacity: 0.6;
    }
    .small {
      @include small-button;
    }
  `,
})
export class DiceRollerDialog {
  protected readonly roller = inject<DiceRoller>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<void>>(DialogRef);
  protected readonly dice = CUSTOM_DICE;
  protected readonly maxDice = MAX_CUSTOM_DICE;
  protected readonly maxModifier = MAX_CUSTOM_MODIFIER;

  protected readonly sides = signal<number>(20);
  protected readonly countText = signal('1');
  protected readonly modifierText = signal('');
  /** A half-typed modifier ("-"): the number field reports it as empty. */
  private readonly badModifier = signal(false);

  protected readonly count = computed(() =>
    this.countText().trim() === '' ? NaN : Number(this.countText()),
  );
  private readonly request = computed<DiceExpression>(() => ({
    count: this.count(),
    sides: this.sides(),
    modifier: this.badModifier() ? NaN : Number(this.modifierText() || 0),
  }));
  protected readonly problem = computed(() => customRollProblem(this.request()));
  protected readonly formula = computed(() => formatDice(this.request()));
  protected readonly latest = computed(() => this.roller.rolls()[0]);
  protected readonly earlier = computed(() => this.roller.rolls().slice(1));

  protected pick(sides: number): void {
    if (sides !== this.sides()) {
      this.sides.set(sides);
      return;
    }
    const count = Number.isInteger(this.count()) ? this.count() : 0;
    this.countText.set(String(Math.max(1, Math.min(MAX_CUSTOM_DICE, count + 1))));
  }

  protected onModifier(event: Event): void {
    const field = event.target as HTMLInputElement;
    this.modifierText.set(field.value);
    this.badModifier.set(field.validity?.badInput ?? false);
  }

  protected reset(): void {
    this.countText.set('1');
    this.modifierText.set('');
    this.badModifier.set(false);
  }

  protected roll(): void {
    if (!this.problem()) this.roller.roll(this.request());
  }
}
