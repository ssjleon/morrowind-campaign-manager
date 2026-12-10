import { inject, Injectable } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { ItemsData } from '../models';
import { buildCatalog, CatalogEntry } from '../rules/catalog';
import { RulesDataService } from './rules-data.service';

/**
 * The whole Armory catalog: weapons.json, armor.json and items.json merged into one list
 * (rules/catalog.ts). items.json (about 630 KB) is downloaded only when it is first needed,
 * when the Armory tab opens or the inventory holds one of its items, and kept afterwards.
 */
@Injectable({ providedIn: 'root' })
export class ArmoryCatalogService {
  private readonly rulesData = inject(RulesDataService);
  private full: Promise<CatalogEntry[]> | null = null;

  /** Every entry, items.json included. A failed download is tried again on the next call. */
  load(): Promise<CatalogEntry[]> {
    this.full ??= firstValueFrom(
      forkJoin({
        weapons: this.rulesData.load('weapons'),
        armor: this.rulesData.load('armor'),
        items: this.rulesData.load('items'),
      }),
    ).then(
      ({ weapons, armor, items }) => buildCatalog(weapons, armor, items),
      (error: unknown) => {
        this.full = null;
        throw error;
      },
    );
    return this.full;
  }

  /** items.json itself (cached by RulesDataService): the potion tables for alchemy. */
  items(): Promise<ItemsData> {
    return firstValueFrom(this.rulesData.load('items'));
  }
}
