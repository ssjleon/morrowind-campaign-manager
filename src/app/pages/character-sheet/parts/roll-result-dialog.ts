import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { createFlexibleConnectedPositionStrategy } from '@angular/cdk/overlay';
import { Component, inject, Injectable, Injector } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RollOutcome } from '../roller';
import { Resized } from './resized';
import { RollResults } from './roll-results';

/** The width from which the result sits over its section instead of the screen's centre. */
const TABLET_QUERY = '(min-width: 48rem)';

export interface RollResultOptions {
  /** On tablets and up, the dialog opens at the top of this element (e.g. the inventory). */
  anchor?: HTMLElement | null;
  /** Where focus goes after closing: the first element still on the page. */
  returnFocus?: readonly (HTMLElement | null | undefined)[];
}

/**
 * A roll result in a dialog, for actions whose button may disappear with the result (the
 * last scroll read: its row goes, so a popover on it would too). Announced with
 * role="alert"; it stays open until Close or Escape (a click outside doesn't close it).
 */
@Component({
  selector: 'app-roll-result-dialog',
  imports: [Resized, RollResults],
  template: `
    <div class="dialog" (appResized)="ref.updatePosition()">
      <app-roll-results
        [outcome]="outcome"
        titleId="roll-result-title"
        announce="assertive"
        (closed)="ref.close()"
      />
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(26rem, calc(100vw - #{$space-4}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-3 $space-4;
      box-shadow: $shadow-popover;
    }
  `,
})
export class RollResultDialog {
  protected readonly outcome = inject<RollOutcome>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<void>>(DialogRef);
}

/** Opens the result dialog; resolves when it closes. */
@Injectable({ providedIn: 'root' })
export class RollResultDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);

  async show(outcome: RollOutcome, options: RollResultOptions = {}): Promise<void> {
    const wide =
      typeof window !== 'undefined' &&
      !!window.matchMedia &&
      window.matchMedia(TABLET_QUERY).matches;
    const anchor = wide ? options.anchor : null;
    const ref = this.dialog.open<void>(RollResultDialog, {
      data: outcome,
      ariaLabelledBy: 'roll-result-title',
      backdropClass: 'app-dialog-backdrop',
      // Escape is handled below; a click on the backdrop must not close it.
      disableClose: true,
      restoreFocus: false,
      ...(anchor
        ? {
            positionStrategy: createFlexibleConnectedPositionStrategy(this.injector, anchor)
              .withPositions([
                { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'top' },
              ])
              .withPush(true)
              .withViewportMargin(8),
          }
        : {}),
    });
    const escape = ref.keydownEvents.subscribe((event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        ref.close();
      }
    });
    await firstValueFrom(ref.closed);
    escape.unsubscribe();
    options.returnFocus?.find((el) => el?.isConnected)?.focus();
  }
}
