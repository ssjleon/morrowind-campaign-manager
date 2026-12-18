import { Component, computed, inject } from '@angular/core';
import { afflictionBadges } from '../logic/affliction-badges';
import { SheetStore } from '../sheet-store';
import { BadgeStrip } from './badge-strip';

/**
 * The active conditions, weaknesses, resistances and immunities as compact badges under the
 * header, in every layout. Only a reminder: they are added and removed in Effects &
 * Afflictions.
 */
@Component({
  selector: 'app-affliction-strip',
  imports: [BadgeStrip],
  template: `<app-badge-strip [badges]="badges()" />`,
  // No badges: no empty grid row on the sheet.
  host: { '[style.display]': "badges().length ? null : 'none'" },
})
export class AfflictionStrip {
  private readonly store = inject(SheetStore);
  protected readonly badges = computed(() => {
    const view = this.store.view();
    const state = this.store.state();
    return view && state ? afflictionBadges(view, state) : [];
  });
}
