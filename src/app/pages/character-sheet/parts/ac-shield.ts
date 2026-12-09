import { Component, computed, inject, signal } from '@angular/core';
import { formatParts } from '../../../rules/roll-parts';
import { SheetStore } from '../sheet-store';

/**
 * The armor class on a small brass shield (an original drawing) in the header bar. Its
 * breakdown shows on hover, focus or tap; Escape closes it.
 */
@Component({
  selector: 'app-ac-shield',
  template: `
    <div class="wrap" [class.open]="open()">
      <button
        type="button"
        class="shield"
        aria-describedby="ac-breakdown"
        [attr.aria-expanded]="open()"
        (click)="open.set(!open())"
        (keydown.escape)="open.set(false)"
      >
        <svg viewBox="0 0 120 140" aria-hidden="true" focusable="false">
          <path class="sh-body" d="M60 4 L112 18 Q114 82 60 136 Q6 82 8 18 Z" />
          <path class="sh-inner" d="M60 14 L103 25 Q104 79 60 124 Q16 79 17 25 Z" />
          <path class="sh-rivet" d="M60 9 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0" />
        </svg>
        <span class="number" aria-hidden="true">{{ ac().total }}</span>
        <span class="caption" aria-hidden="true">AC</span>
        <span class="visually-hidden">Armor class {{ ac().total }}</span>
      </button>
      <p id="ac-breakdown" class="breakdown" role="tooltip">{{ breakdown() }}</p>
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .wrap {
      position: relative;
    }
    .shield {
      position: relative;
      display: grid;
      place-items: center;
      width: $ac-shield-size;
      aspect-ratio: 6 / 7;
      padding: 0;
      border: 0;
      background: none;
      color: $color-heading;
      cursor: pointer;
      &:focus-visible {
        @include focus-ring;
      }
      @media (max-width: $breakpoint-tablet) {
        width: $ac-shield-size-phone;
      }
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .sh-body {
      fill: $color-brass-dark;
      stroke: $color-brass-light;
      stroke-width: 3;
    }
    .sh-inner {
      fill: $color-panel;
      stroke: $color-brass;
      stroke-width: 2;
    }
    .sh-rivet {
      fill: $color-brass-light;
    }
    .number,
    .caption {
      position: relative;
      grid-area: 1 / 1;
      font-family: $font-heading;
      line-height: 1;
    }
    .number {
      font-size: 1.6rem;
      transform: translateY(-0.3rem);
    }
    .caption {
      align-self: end;
      margin-bottom: 22%;
      font-size: 0.7rem;
      color: $color-text-muted;
    }
    .breakdown {
      display: none;
      position: absolute;
      z-index: 3;
      top: 100%;
      left: 0;
      width: max-content;
      max-width: 16rem;
      margin: $space-1 0 0;
      padding: $space-2;
      @include panel-surface;
      box-shadow: $shadow-popover;
      font-size: $font-size-small;
    }
    .wrap:hover .breakdown,
    .wrap:focus-within .breakdown,
    .wrap.open .breakdown {
      display: block;
    }
  `,
})
export class AcShield {
  private readonly store = inject(SheetStore);
  protected readonly ac = computed(() => this.store.view()!.ac);
  protected readonly open = signal(false);

  /** "Base 10 + Spd 2 + Light armor 3 = 15". */
  protected readonly breakdown = computed(
    () => `${formatParts(this.ac().parts)} = ${this.ac().total}`,
  );
}
