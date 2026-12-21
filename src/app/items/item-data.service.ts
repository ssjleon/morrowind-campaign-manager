import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CustomItem, Spell, WeaponsData } from '../models';
import { PotionTable, potionTable } from '../rules/alchemy';
import { CatalogEntry } from '../rules/catalog';
import { CustomContext, customItemEntry } from '../rules/custom-items';
import { ArmoryCatalogService } from '../services/armory-catalog.service';
import { RulesDataService } from '../services/rules-data.service';

export interface ItemData extends CustomContext {
  entries: readonly CatalogEntry[];
  spells: readonly Spell[];
  weapons: WeaponsData;
  potions: PotionTable;
  /** Every ingredient effect of the Armory, A-Z. */
  ingredientEffects: readonly string[];
}

/**
 * What the DM's item dialogs need: the whole Armory, the spells and the potion tables.
 * Loaded once, when the first of them opens (items.json alone is about 630 KB).
 */
@Injectable({ providedIn: 'root' })
export class ItemDataService {
  private readonly rulesData = inject(RulesDataService);
  private readonly armory = inject(ArmoryCatalogService);
  private pending: Promise<ItemData | null> | null = null;

  readonly data = signal<ItemData | null>(null);
  readonly failed = signal(false);
  readonly state = computed(() => (this.data() ? 'ready' : this.failed() ? 'error' : 'loading'));

  /** Null when it couldn't be loaded; the next call tries again. */
  load(): Promise<ItemData | null> {
    if (this.data()) return Promise.resolve(this.data());
    this.pending ??= this.fetch().finally(() => (this.pending = null));
    return this.pending;
  }

  private async fetch(): Promise<ItemData | null> {
    this.failed.set(false);
    try {
      const [entries, items, spells, weapons] = await Promise.all([
        this.armory.load(),
        this.armory.items(),
        firstValueFrom(this.rulesData.load('spells')),
        firstValueFrom(this.rulesData.load('weapons')),
      ]);
      this.data.set({
        entries,
        catalog: new Map(entries.map((e) => [e.id, e])),
        spells: spells.spells,
        spellsById: new Map(spells.spells.map((s) => [s.id, s])),
        weapons,
        potions: potionTable(items),
        ingredientEffects: [...new Set(entries.flatMap((e) => e.ingredientEffects ?? []))].sort(),
      });
    } catch (error) {
      console.error('[items] Loading the item data failed', error);
      this.failed.set(true);
    }
    return this.data();
  }

  /** The entry a custom item works as, under an id of the caller's (list keys). */
  entryOf(item: CustomItem, id: string): CatalogEntry | null {
    const data = this.data();
    return data ? { ...customItemEntry(item, id, data), id } : null;
  }
}
