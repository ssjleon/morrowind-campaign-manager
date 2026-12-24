import { Component, inject, input } from '@angular/core';
import { FeatureRunner } from '../feature-runner';
import { LaterDamageView } from '../logic/derive';
import { RollButton } from './roll-button';

/**
 * Damage a target takes after the hit (Rending Claws' bleeding): a roll button per number of
 * bleeds. The sheet doesn't count bleeds or rounds; the player rolls when the target's turn starts.
 */
@Component({
  selector: 'app-later-damage',
  imports: [RollButton],
  template: `
    @for (d of damage(); track d.featureKey) {
      <div class="row">
        <span class="muted">{{ d.name }}: {{ d.label.toLowerCase() }}</span>
        @for (r of d.rolls; track r.dice) {
          <app-roll-button [text]="r.dice" [label]="d.name + ': ' + r.label" [run]="roll(d, r)" />
        }
      </div>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      margin-top: $space-1;
    }
    .muted {
      @include muted-small;
    }
  `,
})
export class LaterDamage {
  readonly damage = input.required<readonly LaterDamageView[]>();
  private readonly runner = inject(FeatureRunner);

  protected roll(d: LaterDamageView, r: { label: string; dice: string }) {
    return () => this.runner.rollButton(d, r);
  }
}
