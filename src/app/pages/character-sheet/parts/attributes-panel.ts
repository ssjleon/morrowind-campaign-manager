import { Component, computed, inject, signal } from '@angular/core';
import { AttributeId, RollPart } from '../../../models';
import { formatBonus, sumParts } from '../../../rules/roll-parts';
import { Panel } from '../../../shared/panel/panel';
import { damageAttribute, restoreAttribute } from '../logic/actions';
import { AttributeView } from '../logic/derive';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { AmountAction, AmountControl } from './amount-control';
import { RollButton } from './roll-button';

/**
 * The eight attributes: current score, the modifier as a roll button (an attribute check),
 * and an "Adjust" section per attribute for Damage, Restore and Fortify.
 */
@Component({
  selector: 'app-attributes-panel',
  imports: [Panel, RollButton, AmountControl],
  template: `
    <app-panel heading="Attributes">
      <ul class="list">
        @for (a of view().attributes; track a.id) {
          <li class="attribute">
            <div class="row">
              <span class="name">{{ a.name }}</span>
              <span class="score">
                {{ a.current }}
                @if (a.current !== a.normal) {
                  <span class="normal">(normal {{ a.normal }})</span>
                }
              </span>
              <app-roll-button
                [text]="bonus(a.check)"
                [label]="a.name + ' check'"
                [blocked]="view().actProblem"
                [run]="checkRoll(a)"
              />
              <button
                type="button"
                class="adjust"
                [attr.aria-expanded]="open() === a.id"
                [attr.aria-controls]="'adjust-' + a.id"
                (click)="toggle(a.id)"
              >
                Adjust<span class="visually-hidden"> {{ a.name }}</span>
              </button>
            </div>
            @if (a.damage || a.fortify) {
              <p class="changes">
                @if (a.damage) {
                  <span>−{{ a.damage }} damage</span>
                }
                @if (a.fortify) {
                  <span>+{{ a.fortify }} fortified</span>
                }
              </p>
            }
            @if (open() === a.id) {
              <div class="controls" [id]="'adjust-' + a.id">
                <app-amount-control [label]="a.name" [actions]="actions(a.id)" />
                <button type="button" class="small" (click)="ui.openFortify(a.id)">
                  Fortify<span class="visually-hidden"> {{ a.name }}</span>
                </button>
              </div>
            }
          </li>
        }
      </ul>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .attribute + .attribute {
      border-top: 1px solid $color-brass-dark;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr auto auto auto;
      align-items: center;
      gap: $space-2;
      padding: $space-1 0;
    }
    .score {
      font-family: $font-heading;
      font-size: 1.25rem;
      color: $color-heading;
      text-align: right;
    }
    .normal,
    .changes {
      @include muted-small;
    }
    .changes {
      display: flex;
      gap: $space-3;
      margin: 0 0 $space-1;
    }
    .adjust,
    .small {
      @include small-button;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-start;
      padding: $space-2 0;
    }
  `,
})
export class AttributesPanel {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly ui = inject(SheetUi);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly open = signal<AttributeId | null>(null);

  protected bonus(parts: RollPart[]): string {
    return formatBonus(sumParts(parts));
  }

  protected toggle(id: AttributeId): void {
    this.open.update((current) => (current === id ? null : id));
  }

  protected checkRoll(a: AttributeView) {
    return () => this.roller.rollD20({ title: `${a.name} check`, parts: a.check });
  }

  protected actions(id: AttributeId): AmountAction[] {
    return [
      {
        label: 'Damage',
        run: (amount) =>
          this.store.apply(damageAttribute(this.store.state()!, this.view(), id, amount)),
      },
      {
        label: 'Restore',
        run: (amount) =>
          this.store.apply(restoreAttribute(this.store.state()!, this.view(), id, amount)),
      },
    ];
  }
}
