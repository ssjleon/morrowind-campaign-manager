import { Component, computed, inject, signal } from '@angular/core';
import { formatBonus, formatParts } from '../../../rules/roll-parts';
import { Panel } from '../../../shared/panel/panel';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { RollButton } from './roll-button';

/**
 * The armor class on a brass shield (an original drawing), with its breakdown shown on
 * hover, focus or tap, plus the initiative roll.
 */
@Component({
  selector: 'app-defense-panel',
  imports: [Panel, RollButton],
  template: `
    <app-panel heading="Defense">
      <div class="layout">
        <div class="shield-wrap" [class.open]="open()">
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
              <path class="sh-line" d="M30 34 Q60 28 90 34" />
            </svg>
            <span class="number">{{ view().ac.total }}</span>
            <span class="caption">AC</span>
            <span class="visually-hidden">Armor class {{ view().ac.total }}</span>
          </button>
          <p id="ac-breakdown" class="breakdown" role="tooltip">
            {{ breakdown() }}
          </p>
        </div>
        <div class="side">
          <div class="stat">
            <span class="label">Initiative</span>
            <app-roll-button
              [text]="bonus(view().initiative.bonus)"
              label="Initiative"
              [run]="initiative"
            />
          </div>
          <button type="button" class="small" (click)="ui.openFortify('armorClass')">
            Fortify AC
          </button>
        </div>
      </div>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .layout {
      display: flex;
      flex-wrap: wrap;
      gap: $space-4;
      align-items: center;
    }
    .shield-wrap {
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
      stroke-width: 2;
    }
    .sh-inner {
      fill: $color-panel;
      stroke: $color-brass;
      stroke-width: 1.5;
    }
    .sh-rivet {
      fill: $color-brass-light;
    }
    .sh-line {
      fill: none;
      stroke: $color-brass;
      stroke-width: 1;
    }
    .number,
    .caption {
      position: relative;
      font-family: $font-heading;
      line-height: 1;
    }
    .number {
      grid-area: 1 / 1;
      font-size: 2.75rem;
      transform: translateY(-0.25rem);
    }
    .caption {
      grid-area: 1 / 1;
      align-self: end;
      margin-bottom: 1.5rem;
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .breakdown {
      display: none;
      position: absolute;
      z-index: 2;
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
    .shield-wrap:hover .breakdown,
    .shield-wrap:focus-within .breakdown,
    .shield-wrap.open .breakdown {
      display: block;
    }
    .side {
      display: grid;
      gap: $space-2;
      justify-items: start;
    }
    .stat {
      display: flex;
      gap: $space-2;
      align-items: center;
    }
    .label {
      font-family: $font-heading;
      color: $color-heading;
    }
    .small {
      @include small-button;
    }
  `,
})
export class DefensePanel {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly ui = inject(SheetUi);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly open = signal(false);
  protected readonly bonus = formatBonus;

  /** "Base 10 + Spd 2 + Light armor 3 = 15". */
  protected readonly breakdown = computed(() => {
    const ac = this.view().ac;
    return `${formatParts(ac.parts)} = ${ac.total}`;
  });

  protected readonly initiative = () => this.roller.rollInitiative(this.view().initiative.parts);
}
