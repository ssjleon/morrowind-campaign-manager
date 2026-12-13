import { Component, computed, inject, signal } from '@angular/core';
import { formatBonus, formatParts } from '../../../rules/roll-parts';
import { Durability } from '../../../rules/durability';
import { SheetStore } from '../sheet-store';
import { SHIELD_PATHS, SHIELD_VIEWBOX, shieldTextLayout } from './ac-shield-geometry';

/**
 * The armor class on a small brass shield (an original drawing) in the header bar. The
 * number and "AC" are SVG text placed from the viewBox (`ac-shield-geometry.ts`), so they
 * stay centred at every size. The breakdown shows on hover, focus or tap; Escape closes it.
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
        <svg [attr.viewBox]="viewBox" aria-hidden="true" focusable="false">
          <path class="sh-body" [attr.d]="paths.body" />
          <path class="sh-inner" [attr.d]="paths.inner" />
          <path class="sh-rivet" [attr.d]="paths.rivet" />
          <text
            class="number"
            text-anchor="middle"
            [attr.x]="text.number.x"
            [attr.y]="text.number.y"
            [attr.font-size]="text.number.size"
          >
            {{ ac().total }}
          </text>
          <text
            class="caption"
            text-anchor="middle"
            [attr.x]="text.caption.x"
            [attr.y]="text.caption.y"
            [attr.font-size]="text.caption.size"
          >
            AC
          </text>
        </svg>
        <span class="visually-hidden">Armor class {{ ac().total }}</span>
      </button>
      @if (ac().pieces.length) {
        <span class="points" aria-hidden="true"
          >Armor points {{ ac().armorPoints }} → {{ bonus(ac().armorBonus) }}</span
        >
      }
      <div id="ac-breakdown" class="breakdown" role="tooltip">
        @if (ac().pieces.length) {
          <ul class="pieces">
            @for (p of ac().pieces; track $index) {
              <li>
                <span>{{ p.name }}{{ wear(p.durability) }}</span><span class="num">{{ p.points }}</span>
              </li>
            }
          </ul>
          <p class="total">
            Armor points {{ ac().armorPoints }} ÷ 10, rounded down = {{ bonus(ac().armorBonus) }}
          </p>
        } @else {
          <p class="total">No armor worn.</p>
        }
        @if (ac().shield; as s) {
          <p class="total">{{ s.name }} +{{ s.ac }} AC{{ wear(s.durability) }}</p>
        }
        <p>{{ breakdown() }}</p>
      </div>
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .wrap {
      position: relative;
      display: flex;
      align-items: center;
      gap: $space-2;
    }
    .points {
      max-width: 5.5rem;
      font-size: $font-size-small;
      color: $color-text-muted;
      line-height: 1.2;
    }
    .shield {
      position: relative;
      display: block;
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
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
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
    // Placed from the viewBox (ac-shield-geometry.ts), so they scale with the shield.
    .number,
    .caption {
      font-family: $font-heading;
    }
    .number {
      fill: $color-heading;
    }
    .caption {
      fill: $color-text-muted;
    }
    .breakdown {
      display: none;
      position: absolute;
      z-index: 3;
      top: 100%;
      left: 0;
      width: max-content;
      max-width: min(18rem, calc(100vw - #{$space-8}));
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
    .breakdown p {
      margin: 0;
    }
    .pieces {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .pieces li {
      display: flex;
      justify-content: space-between;
      gap: $space-3;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .total {
      margin-bottom: $space-1;
      border-top: 1px solid $color-brass-dark;
    }
  `,
})
export class AcShield {
  private readonly store = inject(SheetStore);
  protected readonly ac = computed(() => this.store.view()!.ac);
  protected readonly open = signal(false);
  protected readonly viewBox = `0 0 ${SHIELD_VIEWBOX.width} ${SHIELD_VIEWBOX.height}`;
  protected readonly paths = SHIELD_PATHS;
  protected readonly text = shieldTextLayout();

  protected readonly bonus = formatBonus;

  /** " (durability 350 / 450)" on damaged gear, else nothing. */
  protected wear(d: Durability | null): string {
    return d && d.current < d.full ? ` (durability ${d.current} / ${d.full})` : '';
  }

  /** "Base 10 + Spd 2 + Light armor 3 = 15". */
  protected readonly breakdown = computed(
    () => `${formatParts(this.ac().parts)} = ${this.ac().total}`,
  );
}
