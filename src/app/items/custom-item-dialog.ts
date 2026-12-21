import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  CUSTOM_DESCRIPTION_MAX,
  CUSTOM_NAME_MAX,
  CustomCategory,
  CustomItem,
  CustomItemBase,
} from '../models';
import { CatalogEntry } from '../rules/catalog';
import {
  blankCustomItem,
  cleanCustomItem,
  CUSTOM_CATEGORIES,
  CUSTOM_CATEGORY_LABEL,
  customItemProblems,
  fromCatalogEntry,
} from '../rules/custom-items';
import { ConfirmService } from '../shared/confirm-dialog/confirm-dialog';
import { ArmoryBrowser } from './armory-browser';
import { CustomItemFields } from './custom-item-fields';
import { ItemDataService } from './item-data.service';
import { ItemDetails } from './item-details';
import { NumberField } from './number-field';
import { SelectField } from './select-field';

export interface CustomItemDialogOptions {
  title: string;
  /** The item to edit, or null for a new one. */
  initial: CustomItem | null;
  /** A new item's name ("Wolf Pelt", from an enemy's loot). */
  name?: string;
  /** Whether "Quest item" starts ticked: off for an enemy's loot. */
  questItem?: boolean;
  /** Saves; null when saved (the dialog closes), else why not (it stays open). */
  save: (item: CustomItem) => Promise<string | null>;
}

/**
 * Creating or editing a custom item: the category first, then exactly the fields that
 * category has (rules/custom-items.ts), or a copy of an Armory item to change. Only the DM's
 * pages open it. Full screen on phones. Open it through CustomItemDialogService.
 */
@Component({
  selector: 'app-custom-item-dialog',
  imports: [ArmoryBrowser, CustomItemFields, ItemDetails, NumberField, SelectField],
  template: `
    <div class="dialog">
      <h2 id="custom-item-title">{{ options.title }}</h2>
      @if (data(); as d) {
        @let i = item();
        <form novalidate (submit)="$event.preventDefault(); save()">
          <div class="grid">
            <app-select-field
              label="Category"
              [value]="i.category"
              [choices]="categories"
              (valueChange)="setCategory($any($event))"
            />
            <label class="name">
              Name
              <input
                id="custom-item-name"
                autocomplete="off"
                [attr.maxlength]="nameMax"
                [value]="i.name"
                (input)="patch({ name: $any($event.target).value })"
              />
            </label>
          </div>

          <details class="copy">
            <summary>Start from an Armory item</summary>
            <p class="hint">
              Copies everything the item has into this form; what it doesn't have stays empty.
            </p>
            <app-armory-browser [entries]="d.entries" [effectNote]="'Every effect is searched'">
              <ng-template let-e>
                <app-item-details [entry]="e" [spells]="d.spells" />
                <button type="button" class="small" (click)="startFrom(e)">
                  Start from this<span class="visually-hidden">: {{ e.name }}</span>
                </button>
              </ng-template>
            </app-armory-browser>
          </details>
          <p class="hint" role="status">{{ copied() }}</p>

          <label>
            Description (optional)
            <textarea
              rows="3"
              [attr.maxlength]="descriptionMax"
              [value]="i.description"
              (input)="patch({ description: $any($event.target).value })"
            ></textarea>
          </label>
          <div class="grid">
            <app-number-field
              label="Weight (lb)"
              step="any"
              [optional]="true"
              [min]="0"
              [value]="i.weight"
              (valueChange)="patch({ weight: $event })"
            />
            <app-number-field
              label="Value (gold)"
              hint="None: it can't be sold"
              [optional]="true"
              [min]="0"
              [value]="i.price"
              (valueChange)="patch({ price: $event })"
            />
          </div>

          <h3>{{ label(i.category) }}</h3>
          <app-custom-item-fields [item]="i" [data]="d" (itemChange)="item.set($event)" />

          @if (preview(); as p) {
            <details class="copy">
              <summary>Preview: what the player sees</summary>
              <app-item-details [entry]="p" [custom]="i" [spells]="d.spells" [showPrice]="true" />
            </details>
          }

          @if (problems().length && tried()) {
            <ul class="problems" role="alert">
              @for (p of problems(); track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
          @if (saveError(); as e) {
            <p class="problems" role="alert">{{ e }}</p>
          }
          <div class="actions">
            <button type="button" class="button" (click)="cancel()">Cancel</button>
            <button
              type="submit"
              class="button-primary"
              [attr.aria-disabled]="problems().length > 0 || saving()"
            >
              {{ saving() ? 'Saving…' : 'Save' }}
            </button>
          </div>
        </form>
      } @else {
        @if (itemData.state() === 'error') {
          <p class="problems" role="alert">Couldn't load the item data.</p>
          <button type="button" class="button" (click)="itemData.load()">Try again</button>
        } @else {
          <p role="status">Loading the Armory…</p>
        }
        <div class="actions">
          <button type="button" class="button" (click)="cancel()">Cancel</button>
        </div>
      }
    </div>
  `,
  styleUrl: './item-dialog.scss',
  host: { '(keydown.escape)': '$event.preventDefault(); cancel()' },
})
export class CustomItemDialog {
  protected readonly options = inject<CustomItemDialogOptions>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<CustomItem | null>>(DialogRef);
  private readonly confirm = inject(ConfirmService);
  protected readonly itemData = inject(ItemDataService);
  protected readonly data = this.itemData.data;

  protected readonly nameMax = CUSTOM_NAME_MAX;
  protected readonly descriptionMax = CUSTOM_DESCRIPTION_MAX;
  protected readonly categories = CUSTOM_CATEGORIES.map((value) => ({
    value,
    label: CUSTOM_CATEGORY_LABEL[value],
  }));

  private readonly questItem = this.options.questItem ?? true;
  private readonly start: CustomItem = this.options.initial ?? {
    ...blankCustomItem('other', this.questItem),
    name: (this.options.name ?? '').slice(0, CUSTOM_NAME_MAX),
  };
  protected readonly item = signal<CustomItem>(this.start);
  protected readonly problems = computed(() => {
    const data = this.data();
    return data ? customItemProblems(this.item(), data) : [];
  });
  protected readonly preview = computed(() =>
    this.problems().length ? null : this.itemData.entryOf(this.item(), 'preview'),
  );
  /** Problems show after the first Save (not while the form is still being filled in). */
  protected readonly tried = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly copied = signal('');

  constructor() {
    void this.itemData.load();
  }

  protected label(category: CustomCategory): string {
    return CUSTOM_CATEGORY_LABEL[category];
  }

  protected patch(change: Partial<CustomItemBase>): void {
    this.item.update((i) => ({ ...i, ...change }));
  }

  /** Another category has other fields: only the shared ones stay. */
  protected setCategory(category: CustomCategory): void {
    const { name, description, weight, price } = this.item();
    this.item.set({
      ...blankCustomItem(category, this.questItem),
      name,
      description,
      weight,
      price,
    });
  }

  protected startFrom(entry: CatalogEntry): void {
    const copy = fromCatalogEntry(entry, this.data()!.spellsById);
    if (copy) this.item.set(copy);
    this.copied.set(
      copy
        ? `Copied ${entry.name} into the form.`
        : `${entry.name} has no custom version: give it from the Armory.`,
    );
  }

  protected async save(): Promise<void> {
    this.tried.set(true);
    if (this.problems().length || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    const item = cleanCustomItem(this.item(), this.data()!);
    const problem = await this.options.save(item);
    this.saving.set(false);
    if (problem) this.saveError.set(problem);
    else this.ref.close(item);
  }

  protected async cancel(): Promise<void> {
    if (this.saving()) return;
    if (
      this.item() !== this.start &&
      !(await this.confirm.ask({
        title: 'Discard your changes?',
        message: 'What you filled in for this item will not be saved.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
      }))
    ) {
      return;
    }
    this.ref.close(null);
  }
}

/** Opens the custom item form; resolves the saved item, or null when cancelled. */
@Injectable({ providedIn: 'root' })
export class CustomItemDialogService {
  private readonly dialog = inject(Dialog);

  async edit(options: CustomItemDialogOptions): Promise<CustomItem | null> {
    const ref = this.dialog.open<CustomItem | null>(CustomItemDialog, {
      data: options,
      ariaLabelledBy: 'custom-item-title',
      backdropClass: 'app-dialog-backdrop',
      // Escape and the backdrop go through Cancel (it asks when something changed).
      disableClose: true,
      autoFocus: 'first-tabbable',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
