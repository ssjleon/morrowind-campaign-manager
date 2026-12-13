import { Component, input } from '@angular/core';

/** An outline die, drawn in the text colour. Decorative: write the die's name beside it. */
@Component({
  selector: 'app-die-icon',
  template: `
    <svg
      [attr.viewBox]="sides() === 100 ? '0 0 68 48' : '0 0 48 48'"
      aria-hidden="true"
      focusable="false"
    >
      @switch (sides()) {
        @case (4) {
          <path d="M24 5 43 32 28 43 5 36ZM24 5 28 43" />
        }
        @case (6) {
          <path d="M24 4 42 14V34L24 44 6 34V14ZM6 14 24 24 42 14M24 24V44" />
        }
        @case (8) {
          <path d="M24 3 44 24 24 45 4 24ZM4 24 18 29 44 24M24 3 18 29 24 45" />
        }
        @case (10) {
          <path [attr.d]="d10" />
        }
        @case (12) {
          <path
            d="M24 4 35.8 7.8 43 17.8V30.2L35.8 40.2 24 44 12.2 40.2 5 30.2V17.8L12.2 7.8ZM24 13 34.5 20.6 30.5 32.9H17.5L13.5 20.6ZM24 13V4M34.5 20.6 43 17.8M30.5 32.9 35.8 40.2M17.5 32.9 12.2 40.2M13.5 20.6 5 17.8"
          />
        }
        @case (100) {
          <path [attr.d]="d10" transform="translate(20 0)" />
          <path class="front" [attr.d]="d10" />
        }
        @default {
          <path
            d="M24 3 42 13.5V34.5L24 45 6 34.5V13.5ZM24 12 35 32H13ZM24 12V3M24 12 42 13.5M24 12 6 13.5M35 32 42 13.5M35 32 42 34.5M35 32 24 45M13 32 24 45M13 32 6 34.5M13 32 6 13.5"
          />
        }
      }
    </svg>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: inline-flex;
    }
    svg {
      height: 2.25rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }
    // The d100's front die covers the one behind it.
    .front {
      fill: $color-panel;
    }
  `,
})
export class DieIcon {
  readonly sides = input.required<number>();
  protected readonly d10 =
    'M24 4 44 22V27L24 44 4 27V22ZM24 4 15 26 24 32 33 26ZM15 26 4 25M33 26 44 25M24 32V44';
}
