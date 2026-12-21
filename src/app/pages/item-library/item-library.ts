import { Component, computed, effect, inject, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { CustomItemDialogService } from '../../items/custom-item-dialog';
import { CustomItemList } from '../../items/custom-item-list';
import { ItemDataService } from '../../items/item-data.service';
import { ItemDetails } from '../../items/item-details';
import { SavedCustomItem, WithId } from '../../models';
import { CUSTOM_CATEGORY_LABEL } from '../../rules/custom-items';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';

type Item = WithId<SavedCustomItem>;

/**
 * The DM's custom items (/items): create, edit, duplicate, delete. They are given to players
 * from a campaign page or the DM screen, always as a copy, so nothing here changes an item a
 * player already has. Only the owner reads it. A normal page with a background.
 */
@Component({
  selector: 'app-item-library',
  imports: [ItemDetails, Panel, RouterLink],
  template: `
    <app-panel heading="Custom items" [level]="1">
      <p class="muted">
        Items you write yourself, usable in every campaign you run. Give them with Give item on a
        campaign page or the DM screen. Players get a copy: changing or deleting one here never
        changes theirs.
      </p>
      <div class="line">
        <button type="button" class="button-primary" [disabled]="list.busy()" (click)="edit(null)">
          New item
        </button>
        <a class="button" routerLink="/dashboard">Back to your dashboard</a>
      </div>

      @switch (list.state()) {
        @case ('loading') {
          <p class="muted" role="status">Loading your items…</p>
        }
        @case ('error') {
          <p class="error" role="alert">
            Couldn't load your items. Check your connection and reload the page.
          </p>
        }
        @default {
          @if (!rows().length) {
            <p class="muted">No custom items yet. Create one to get started.</p>
          } @else {
            <ul>
              @for (row of rows(); track row.saved.id) {
                <li>
                  <h2>{{ row.saved.item.name }}</h2>
                  <p class="muted">{{ label[row.saved.item.category] }}</p>
                  @if (row.entry; as e) {
                    <details>
                      <summary>Details</summary>
                      <app-item-details
                        [entry]="e"
                        [custom]="row.saved.item"
                        [spells]="itemData.data()?.spells ?? []"
                        [showPrice]="true"
                      />
                    </details>
                  }
                  <div class="line">
                    <button
                      type="button"
                      class="button"
                      [disabled]="list.busy()"
                      [attr.aria-label]="'Edit ' + row.saved.item.name"
                      (click)="edit(row.saved)"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="button"
                      [disabled]="list.busy()"
                      [attr.aria-label]="'Duplicate ' + row.saved.item.name"
                      (click)="list.duplicate(row.saved)"
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      class="button-danger"
                      [disabled]="list.busy()"
                      [attr.aria-label]="'Delete ' + row.saved.item.name"
                      (click)="remove(row.saved)"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              }
            </ul>
          }
        }
      }
      <p class="status" role="status">{{ list.status() }}</p>
      @if (list.error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    :host {
      display: block;
      max-width: 52rem;
      margin: 0 auto;
    }
    .muted {
      margin: 0 0 $space-2;
      color: $color-text-muted;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
    }
    ul {
      @include plain-list;
      margin-top: $space-4;
    }
    li {
      padding: $space-3 0;
      border-top: 1px solid $color-brass-dark;
    }
    h2 {
      margin: 0;
      font-size: $font-size-h2;
      overflow-wrap: anywhere;
    }
    summary {
      @include focus-ring;
      line-height: $touch-target;
      color: $color-heading;
      cursor: pointer;
    }
    .status {
      margin: $space-3 0 0;
      color: $color-success-text;
      &:empty {
        display: none;
      }
    }
    .error {
      color: $color-error-text;
    }
  `,
  providers: [CustomItemList],
})
export class ItemLibraryPage {
  private readonly auth = inject(AuthService);
  private readonly editor = inject(CustomItemDialogService);
  private readonly confirm = inject(ConfirmService);
  protected readonly list = inject(CustomItemList);
  protected readonly itemData = inject(ItemDataService);
  protected readonly label = CUSTOM_CATEGORY_LABEL;

  protected readonly rows = computed(() =>
    this.list
      .items()
      .map((saved) => ({ saved, entry: this.itemData.entryOf(saved.item, saved.id) })),
  );

  constructor() {
    void this.itemData.load();
    // Behind authGuard and verifiedGuard: open the list once the user is known.
    let opened = false;
    effect(() => {
      const user = this.auth.user();
      if (!user || opened) return;
      opened = true;
      untracked(() => this.list.open(user.uid));
    });
  }

  protected edit(saved: Item | null): void {
    void this.editor.edit({
      title: saved ? `Edit ${saved.item.name}` : 'New custom item',
      initial: saved?.item ?? null,
      save: (item) => this.list.save(saved?.id ?? null, item),
    });
  }

  protected async remove(saved: Item): Promise<void> {
    const ok = await this.confirm.ask({
      title: `Delete ${saved.item.name}?`,
      message: 'It is deleted from your items. Players who already have it keep theirs.',
      confirmLabel: 'Delete',
    });
    if (ok) await this.list.remove(saved);
  }
}
