import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  contentChild,
  input,
  linkedSignal,
  signal,
  TemplateRef,
} from '@angular/core';
import { effectSuggestions, hasKnownEffect, KnownEffect } from '../rules/alchemy';
import {
  CATALOG_CATEGORIES,
  CatalogCategory,
  CatalogEntry,
  CatalogFilters,
  CatalogSort,
  CATEGORY_LABEL,
  emptyFilters,
  filterCatalog,
  filterOptions,
  pageOf,
  SelectFilter,
  sortCatalog,
} from '../rules/catalog';
import { EffectSearch } from '../pages/character-sheet/parts/effect-search';

const FILTER_LABEL: Record<SelectFilter, string> = {
  skill: 'Weapon skill',
  armorType: 'Armor type',
  slot: 'Slot',
  material: 'Material',
  rarity: 'Rarity',
  quality: 'Quality',
  school: 'School',
  spellLevel: 'Spell level',
};

/** Orders that read better than A-Z. */
const VALUE_ORDER: Partial<Record<SelectFilter, string[]>> = {
  rarity: ['common', 'generic', 'unique', 'artifact'],
  armorType: ['Light', 'Medium', 'Heavy'],
  spellLevel: ['Novice', 'Apprentice', 'Journeyman', 'Expert', 'Master'],
  quality: [
    'Bargain',
    'Cheap',
    'Standard',
    'Quality',
    'Exclusive',
    'Common',
    'Expensive',
    'Extravagant',
    'Exquisite',
    'Apprentice',
    'Journeyman',
    'Master',
    'Grandmaster',
  ],
};

function ordered(key: SelectFilter, values: string[]): string[] {
  const order = VALUE_ORDER[key];
  if (!order) return values;
  const rank = (v: string) => (order.includes(v) ? order.indexOf(v) : order.length);
  return [...values].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

let nextId = 0;

/** Every effect by name: the DM's view (a player's hides the unknown ones). */
export function allEffects(entry: Pick<CatalogEntry, 'ingredientEffects'>): KnownEffect[] {
  return (entry.ingredientEffects ?? []).map((name, index) => ({ index, name }));
}

/**
 * The Armory's search: name, category and the filters that apply to it, price range, sort,
 * 50 per page. Shared by the sheet's Armory tab and the DM's item dialogs; what an open row
 * shows is the caller's `<ng-template let-e>`.
 */
@Component({
  selector: 'app-armory-browser',
  imports: [EffectSearch, NgTemplateOutlet],
  template: `
    <form class="filters" role="search" (submit)="$event.preventDefault()">
      <div class="field search">
        <label [for]="id + '-search'">Search by name</label>
        <input
          [id]="id + '-search'"
          type="search"
          placeholder="e.g. longsword"
          [value]="filters().search"
          (input)="set('search', $any($event.target).value)"
        />
      </div>
      <div class="field">
        <label [for]="id + '-category'">Category</label>
        <select [id]="id + '-category'" (change)="setCategory($any($event.target).value)">
          <option value="" [selected]="!filters().category">All</option>
          @for (c of categories(); track c) {
            <option [value]="c" [selected]="filters().category === c">{{ label(c) }}</option>
          }
        </select>
      </div>
      @for (f of selects(); track f.key) {
        <div class="field">
          <label [for]="id + '-' + f.key">{{ f.label }}</label>
          <select [id]="id + '-' + f.key" (change)="set(f.key, $any($event.target).value)">
            <option value="" [selected]="!filters()[f.key]">Any</option>
            @for (v of f.options; track v) {
              <option [value]="v" [selected]="filters()[f.key] === v">{{ v }}</option>
            }
          </select>
        </div>
      }
      @if (!filters().category || filters().category === 'ingredient' || effect()) {
        <app-effect-search
          class="search"
          [id]="id + '-effect'"
          [suggestions]="effectOptions()"
          [value]="effect()"
          [note]="effectNote()"
          (valueChange)="setEffect($event)"
        />
      }
      <div class="field price">
        <span class="legend" [id]="id + '-price'">Price (gold)</span>
        <div class="range" role="group" [attr.aria-labelledby]="id + '-price'">
          <label class="visually-hidden" [for]="id + '-min'">Minimum price</label>
          <input
            [id]="id + '-min'"
            type="number"
            inputmode="numeric"
            min="0"
            placeholder="min"
            [value]="filters().minPrice ?? ''"
            (input)="setPrice('minPrice', $any($event.target).value)"
          />
          <span aria-hidden="true">–</span>
          <label class="visually-hidden" [for]="id + '-max'">Maximum price</label>
          <input
            [id]="id + '-max'"
            type="number"
            inputmode="numeric"
            min="0"
            placeholder="max"
            [value]="filters().maxPrice ?? ''"
            (input)="setPrice('maxPrice', $any($event.target).value)"
          />
        </div>
      </div>
      <div class="field">
        <label [for]="id + '-sort'">Sort by</label>
        <select [id]="id + '-sort'" (change)="setSort($any($event.target).value)">
          <option value="name" [selected]="sort() === 'name'">Name</option>
          <option value="price" [selected]="sort() === 'price'">Price</option>
          <option value="weight" [selected]="sort() === 'weight'">Weight</option>
        </select>
      </div>
    </form>

    <div class="summary">
      <p class="count" role="status">
        {{ results().length }} result{{ results().length === 1 ? '' : 's' }}
      </p>
      <button type="button" class="small" (click)="clear()">Clear filters</button>
    </div>

    @if (page().items.length) {
      <ul class="results">
        @for (e of page().items; track e.id) {
          <li>
            <button
              type="button"
              class="row"
              [attr.aria-expanded]="open() === e.id"
              [attr.aria-controls]="id + '-details-' + e.id"
              (click)="toggle(e)"
            >
              <span class="name">{{ e.name }}</span>
              <span class="cat">{{ label(e.category) }}</span>
              <span class="stat">{{ stat(e) }}</span>
              <span class="num">{{ e.price === null ? '—' : e.price + ' g' }}</span>
              <span class="num">{{ e.weight === null ? '—' : e.weight + ' lb' }}</span>
            </button>
            @if (open() === e.id) {
              <div [id]="id + '-details-' + e.id">
                <ng-container
                  [ngTemplateOutlet]="details()"
                  [ngTemplateOutletContext]="{ $implicit: e }"
                />
              </div>
            }
          </li>
        }
      </ul>
      @if (page().pages > 1) {
        <nav class="pager" aria-label="Result pages">
          <button type="button" class="small" [disabled]="page().page === 0" (click)="go(-1)">
            Previous
          </button>
          <span>Page {{ page().page + 1 }} of {{ page().pages }}</span>
          <button
            type="button"
            class="small"
            [disabled]="page().page >= page().pages - 1"
            (click)="go(1)"
          >
            Next
          </button>
        </nav>
      }
    } @else {
      <p class="muted">{{ empty() }}</p>
    }
  `,
  styleUrl: './armory-browser.scss',
})
export class ArmoryBrowser {
  readonly entries = input.required<readonly CatalogEntry[]>();
  /** The name typed at the start ("Search the Armory" from a loot line). */
  readonly search = input('');
  /** An ingredient's effects as this reader may see them. */
  readonly effectsOf = input<(entry: CatalogEntry) => KnownEffect[]>(allEffects);
  readonly effectNote = input('Only effects you know are searched');
  readonly empty = input('No items match. Try fewer filters.');
  protected readonly details =
    contentChild.required<TemplateRef<{ $implicit: CatalogEntry }>>(TemplateRef);

  protected readonly id = `armory-${nextId++}`;
  /** Only the categories there is something in. */
  protected readonly categories = computed(() => {
    const present = new Set(this.entries().map((e) => e.category));
    return ([...CATALOG_CATEGORIES, 'other'] as const).filter((c) => present.has(c));
  });

  protected readonly filters = linkedSignal<CatalogFilters>(() => ({
    ...emptyFilters(),
    search: this.search(),
  }));
  protected readonly sort = signal<CatalogSort>('name');
  private readonly pageIndex = signal(0);
  protected readonly open = signal<string | null>(null);
  /** The ingredient effect searched for (known effects only); kept out of the catalog filters. */
  protected readonly effect = signal('');

  /** The entries of the chosen category: what the other filters offer. */
  private readonly inCategory = computed(() => {
    const category = this.filters().category;
    const all = this.entries();
    return category ? all.filter((e) => e.category === category) : all;
  });

  /** Only the filters with a choice to make in this category. */
  protected readonly selects = computed(() => {
    const entries = this.inCategory();
    const keys: SelectFilter[] = this.filters().category
      ? ['skill', 'armorType', 'slot', 'material', 'rarity', 'quality', 'school', 'spellLevel']
      : ['rarity'];
    return keys
      .map((key) => ({
        key,
        label: FILTER_LABEL[key],
        options: ordered(key, filterOptions(entries, key)),
      }))
      .filter((f) => f.options.length > 1);
  });

  protected readonly results = computed(() => {
    const matching = filterCatalog(this.entries(), this.filters());
    const effect = this.effect().trim();
    // With an effect typed, only ingredients with that effect, among the ones the character knows.
    const shown = effect
      ? matching.filter((e) => e.ingredientEffects && hasKnownEffect(this.effectsOf()(e), effect))
      : matching;
    return sortCatalog(shown, this.sort());
  });

  /** Every known ingredient effect, for the suggestions (never a hidden one). */
  protected readonly effectOptions = computed(() =>
    effectSuggestions(
      this.entries()
        .filter((e) => e.ingredientEffects)
        .map((e) => this.effectsOf()(e)),
    ),
  );
  protected readonly page = computed(() => pageOf(this.results(), this.pageIndex()));

  /** The key stat; an ingredient shows only the effects the character knows. */
  protected stat(e: CatalogEntry): string {
    if (!e.ingredientEffects) return e.keyStat;
    return this.effectsOf()(e)
      .map((k) => k.name ?? '???')
      .join(', ');
  }

  protected label(category: CatalogCategory): string {
    return CATEGORY_LABEL[category];
  }

  private update(change: Partial<CatalogFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
    this.pageIndex.set(0);
    this.open.set(null);
  }

  protected set(key: 'search' | SelectFilter, value: string): void {
    this.update({ [key]: value });
  }

  /** A new category clears the filters that belong to another one. */
  protected setCategory(value: string): void {
    if (value && value !== 'ingredient') this.effect.set('');
    this.update({
      ...emptyFilters(),
      search: this.filters().search,
      category: value as CatalogCategory | '',
    });
  }

  protected setPrice(key: 'minPrice' | 'maxPrice', text: string): void {
    const value = text.trim() === '' ? null : Number(text);
    this.update({ [key]: value === null || Number.isNaN(value) ? null : value });
  }

  protected setSort(value: string): void {
    this.sort.set(value as CatalogSort);
    this.pageIndex.set(0);
  }

  protected setEffect(value: string): void {
    this.effect.set(value);
    this.pageIndex.set(0);
    this.open.set(null);
  }

  protected clear(): void {
    this.effect.set('');
    this.update(emptyFilters());
  }

  protected go(step: number): void {
    this.pageIndex.set(this.page().page + step);
    this.open.set(null);
  }

  protected toggle(entry: CatalogEntry): void {
    this.open.update((id) => (id === entry.id ? null : entry.id));
  }
}
