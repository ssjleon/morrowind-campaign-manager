import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
  STANDARD_DROPDOWN_BELOW_POSITIONS,
} from '@angular/cdk/overlay';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';

let nextId = 0;

/** Time to move the pointer from the name to the explanation before it closes. */
const CLOSE_DELAY_MS = 150;

/**
 * A name that explains itself: hover it, focus it with the keyboard or tap it. The text is in
 * a CDK overlay (drawn above the page), so a scrolling table can't cut it off. Escape or a
 * click elsewhere closes it.
 *
 * Screen readers get the text through aria-describedby, from a `hidden` copy that is always
 * there. `hidden` text can still be a description, but isn't read as part of a table header.
 *
 *   <app-info-tip label="Strength" text="Affects ..." extra="Skills: ..." />
 */
@Component({
  selector: 'app-info-tip',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay],
  template: `
    <button
      type="button"
      class="trigger"
      cdkOverlayOrigin
      #origin="cdkOverlayOrigin"
      [attr.aria-describedby]="id"
      (pointerenter)="onEnter($event)"
      (pointerleave)="onLeave($event)"
      (focus)="onFocus($event)"
      (blur)="close()"
      (click)="onClick()"
    >
      {{ label() }}
    </button>
    <span hidden [id]="id">{{ text() }} {{ extra() }}</span>
    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayPush]="true"
      [cdkConnectedOverlayViewportMargin]="8"
      (overlayOutsideClick)="close()"
      (detach)="close()"
    >
      <div
        class="bubble"
        aria-hidden="true"
        (pointerenter)="onEnter($event)"
        (pointerleave)="onLeave($event)"
      >
        <p>{{ text() }}</p>
        @if (extra()) {
          <p class="extra">{{ extra() }}</p>
        }
      </div>
    </ng-template>
  `,
  styleUrl: './info-tip.scss',
})
export class InfoTip {
  readonly label = input.required<string>();
  readonly text = input.required<string>();
  /** A second, quieter line. */
  readonly extra = input('');

  protected readonly id = `info-tip-${nextId++}`;
  protected readonly open = signal(false);
  protected readonly positions: ConnectedPosition[] = STANDARD_DROPDOWN_BELOW_POSITIONS;
  /** Opened by a click or tap: moving the pointer away doesn't close it. */
  private pinned = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  // A finger also sends pointerenter and pointerleave; taps are handled by click alone.
  protected onEnter(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    clearTimeout(this.timer);
    this.open.set(true);
  }

  protected onLeave(event: PointerEvent): void {
    if (event.pointerType === 'touch' || this.pinned) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), CLOSE_DELAY_MS);
  }

  /** Only keyboard focus opens it; a click focuses the button too and is handled below. */
  protected onFocus(event: FocusEvent): void {
    if ((event.target as HTMLElement).matches(':focus-visible')) this.open.set(true);
  }

  protected onClick(): void {
    if (this.pinned) {
      this.close();
    } else {
      this.pinned = true;
      this.open.set(true);
    }
  }

  protected close(): void {
    clearTimeout(this.timer);
    this.pinned = false;
    this.open.set(false);
  }
}
