import { Component, computed, inject, signal } from '@angular/core';
import { FortifyEffect } from '../../../models';
import { formatBonus } from '../../../rules/roll-parts';
import { Panel } from '../../../shared/panel/panel';
import { removeEffect, targetLabel } from '../logic/actions';
import { AttackView } from '../logic/derive';
import { DamageOption, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { RollButton } from './roll-button';

/** Active Fortify effects as removable badges. They stay until the player removes them. */
@Component({
  selector: 'app-effects-panel',
  imports: [Panel],
  template: `
    <app-panel heading="Active effects">
      @if (effects().length) {
        <ul class="badges">
          @for (e of effects(); track e.id) {
            <li class="badge">
              <span>Fortify {{ label(e) }} +{{ e.amount }}</span>
              <span class="source">{{ e.source }}</span>
              <button type="button" class="remove" (click)="remove(e)">
                <span aria-hidden="true">×</span>
                <span class="visually-hidden">Remove Fortify {{ label(e) }} ({{ e.source }})</span>
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="empty">No active effects.</p>
      }
      @if (problem(); as p) {
        <p class="field-error" role="alert">{{ p }}</p>
      }
      <button type="button" class="small" (click)="ui.openFortify('health')">Add effect</button>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .badges {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin-bottom: $space-3;
    }
    .badge {
      display: flex;
      align-items: center;
      gap: $space-2;
      padding: 0 0 0 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
    }
    .source,
    .empty {
      @include muted-small;
    }
    .empty {
      margin: 0 0 $space-3;
    }
    .remove {
      min-width: $touch-target-compact;
      min-height: $touch-target-compact;
      border: 0;
      background: none;
      color: $color-text;
      font-size: 1.25rem;
      cursor: pointer;
      &:hover {
        color: $color-heading;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .small {
      @include small-button;
    }
  `,
})
export class EffectsPanel {
  private readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);
  protected readonly effects = computed(() => this.store.state()?.effects ?? []);
  protected readonly problem = signal<string | null>(null);

  protected label(effect: FortifyEffect): string {
    return targetLabel(this.store.view()!, effect.target);
  }

  protected remove(effect: FortifyEffect): void {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return;
    this.problem.set(this.store.apply(removeEffect(state, view, effect.id)));
  }
}

/** Equipped weapons: the hit roll (then "Roll damage") and a damage roll on its own. */
@Component({
  selector: 'app-attacks-panel',
  imports: [Panel, RollButton],
  template: `
    <app-panel heading="Attacks">
      @if (view().attacks.length) {
        <ul class="list">
          @for (a of view().attacks; track a.itemId) {
            <li class="attack">
              <span class="name">
                {{ a.weapon.name }}
                @if (a.critMin < 20) {
                  <span class="note">crit {{ a.critMin }}-20</span>
                }
                @if (a.enchantment) {
                  <span class="note enchant">{{ a.enchantment }}</span>
                }
              </span>
              <span class="rolls">
                <span class="note">Hit</span>
                <app-roll-button
                  [text]="bonus(a.hitBonus)"
                  [label]="a.weapon.name + ' attack'"
                  [blocked]="view().actProblem"
                  [run]="hit(a)"
                />
                <span class="note">Damage</span>
                <app-roll-button
                  [text]="a.damageText"
                  [label]="a.weapon.name + ' damage'"
                  [blocked]="view().actProblem"
                  [run]="damage(a)"
                />
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="empty">No weapon equipped. Equip one in your inventory.</p>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .attack {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: $space-2;
      padding: $space-1 0;
    }
    .attack + .attack {
      border-top: 1px solid $color-brass-dark;
    }
    .rolls {
      display: flex;
      align-items: center;
      gap: $space-2;
    }
    .note,
    .empty {
      @include muted-small;
    }
    .empty {
      margin: 0;
    }
    .enchant {
      display: block;
    }
  `,
})
export class AttacksPanel {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly bonus = formatBonus;

  private option(a: AttackView): DamageOption {
    return { label: a.damageText, formula: a.damage, onHit: true };
  }

  protected hit(a: AttackView) {
    return () =>
      this.roller.rollD20({
        title: `${a.weapon.name} attack`,
        parts: a.hitParts,
        hit: true,
        critMin: a.critMin,
        damage: [this.option(a)],
        note: this.view().attackNotes.join('. ') || null,
      });
  }

  protected damage(a: AttackView) {
    return () => this.roller.rollDamage(a.weapon.name, this.option(a));
  }
}
