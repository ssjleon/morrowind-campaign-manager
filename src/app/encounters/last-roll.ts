import { Component, input } from '@angular/core';
import { StatRollResult } from './stat-roller';

/** The last roll of an open stat block, in view at the bottom of its panel. */
@Component({
  selector: 'app-last-roll',
  template: `
    @let r = roll();
    <p class="r-title">{{ r.title }}</p>
    <p class="r-headline" role="status">{{ r.headline }}</p>
    <p class="r-detail">{{ r.detail }}</p>
    @for (n of r.notes; track n) {
      <p class="r-detail">{{ n }}</p>
    }
    @for (f of r.followUps; track f.label) {
      <button type="button" class="small" (click)="f.run()">{{ f.label }}</button>
    }
  `,
  styleUrl: './last-roll.scss',
  host: { role: 'region', 'aria-label': 'Last roll', class: 'result' },
})
export class LastRoll {
  readonly roll = input.required<StatRollResult>();
}
