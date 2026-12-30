import { Component, inject } from '@angular/core';
import { ArmoryBrowser } from './armory-browser';
import { ItemDataService } from './item-data.service';
import { ItemDetails } from './item-details';

/**
 * The DM's Armory, view only: every item with its details, nothing to buy, add or offer and
 * nothing written. Ingredients show every effect (a player's sheet hides the unknown ones).
 * Shared by the page (/armory) and the DM screen's dialog; items.json loads when it is shown.
 */
@Component({
  selector: 'app-armory-view',
  imports: [ArmoryBrowser, ItemDetails],
  template: `
    <p class="intro">
      Every item in the Armory, for planning. To give one to a player, use Give item on the campaign
      page or the DM screen.
    </p>
    @if (itemData.data(); as d) {
      <app-armory-browser [entries]="d.entries" effectNote="Every effect is searched">
        <ng-template let-e><app-item-details [entry]="e" [spells]="d.spells" /></ng-template>
      </app-armory-browser>
    } @else if (itemData.state() === 'error') {
      <p class="error" role="alert">Couldn't load the Armory.</p>
      <button type="button" class="button" (click)="itemData.load()">Retry</button>
    } @else {
      <p role="status">Loading the Armory…</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
    }
    .intro {
      margin: 0 0 $space-3;
      color: $color-text-muted;
    }
    .error {
      color: $color-error-text;
    }
  `,
})
export class ArmoryView {
  protected readonly itemData = inject(ItemDataService);

  constructor() {
    void this.itemData.load();
  }
}
