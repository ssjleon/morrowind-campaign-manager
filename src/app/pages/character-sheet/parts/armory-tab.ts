import { Component, inject, OnInit } from '@angular/core';
import { ArmoryBrowser } from '../../../items/armory-browser';
import { CatalogEntry } from '../../../rules/catalog';
import { SheetStore } from '../sheet-store';
import { ArmoryDetails } from './armory-details';

/**
 * The Armory: every weapon, piece of armor, shield, item of clothing, potion, poison,
 * ingredient, tool and scroll, searchable and filterable (items/armory-browser.ts). A result
 * opens its details, with Buy (gold) and Add (loot or a gift). items.json loads on first open.
 */
@Component({
  selector: 'app-armory-tab',
  imports: [ArmoryBrowser, ArmoryDetails],
  template: `
    @switch (store.catalogState()) {
      @case ('full') {
        <app-armory-browser [entries]="store.catalogEntries()" [effectsOf]="effectsOf">
          <ng-template let-e><app-armory-details [entry]="e" /></ng-template>
        </app-armory-browser>
      }
      @case ('error') {
        <p class="field-error" role="alert">
          Couldn't load the Armory.
          <button type="button" class="small" (click)="store.loadFullCatalog()">Retry</button>
        </p>
      }
      @default {
        <p class="muted" role="status">Loading the Armory…</p>
      }
    }
  `,
  styles: `
    @use 'sheet' as *;
    .muted {
      @include muted-small;
      margin: 0;
    }
    .small {
      @include small-button;
    }
  `,
})
export class ArmoryTab implements OnInit {
  protected readonly store = inject(SheetStore);
  /** An ingredient shows (and is searched by) only the effects the character knows. */
  protected readonly effectsOf = (entry: CatalogEntry) => this.store.knownEffectsOf(entry);

  ngOnInit(): void {
    void this.store.loadFullCatalog();
  }
}
