import { Component, inject, input } from '@angular/core';
import { CreatureView } from '../../../campaigns/creatures';
import { HealthChange, HealthForm } from '../../../encounters/health-form';
import { EnemyBar } from '../../../shared/enemy-bar';
import { CreatureActions } from '../creature-actions';
import { SheetStore } from '../sheet-store';

/** A creature's Health with its bar, and Damage / Heal (not on the DM's read-only sheet). */
@Component({
  selector: 'app-creature-health',
  imports: [EnemyBar, HealthForm],
  template: `
    @let c = creature();
    @if (c.stats; as s) {
      <p class="health">
        <span
          >Health {{ s.health }} / {{ s.max
          }}{{ c.effect.temp ? ' (+' + c.effect.temp + ' temporary)' : '' }}</span
        >
        <app-enemy-bar [bar]="s.bar" />
      </p>
      @if (!store.readOnly()) {
        <app-health-form
          [name]="c.effect.name"
          [health]="s.health"
          [max]="s.max"
          [defenses]="s.block.defenses"
          [idPrefix]="idPrefix() + '-' + c.effect.id"
          [damage]="damage"
          [heal]="heal"
        />
      }
    }
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
      margin-bottom: $space-2;
    }
    .health {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2 $space-3;
      margin: 0 0 $space-2;
    }
  `,
})
export class CreatureHealth {
  protected readonly store = inject(SheetStore);
  private readonly actions = inject(CreatureActions);
  readonly creature = input.required<CreatureView>();
  /** Unique per place it is shown (the tab, the stat block). */
  readonly idPrefix = input('creature');

  protected readonly damage = (change: HealthChange) =>
    this.actions.damage(this.creature().effect.id, change);
  protected readonly heal = (amount: number) =>
    this.actions.heal(this.creature().effect.id, amount);
}
