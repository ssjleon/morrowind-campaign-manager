import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface PickOptions {
  title: string;
  message: string;
  items: { id: string; label: string; detail?: string }[];
  /** Each item's button: "Copy here" → "Copy here: Ambush" for screen readers. */
  actionLabel: string;
  /** Shown instead of the list when there is nothing to pick. */
  empty: string;
}

/** Picks one item of a short list: "From library…" and "Copy to campaign…". */
@Component({
  selector: 'app-pick-dialog',
  template: `
    <div class="dialog">
      <h2 id="pick-title">{{ options.title }}</h2>
      <p id="pick-message">{{ options.message }}</p>
      @if (options.items.length) {
        <ul class="items">
          @for (item of options.items; track item.id) {
            <li>
              <span class="text">
                <span class="label">{{ item.label }}</span>
                @if (item.detail) {
                  <span class="detail">{{ item.detail }}</span>
                }
              </span>
              <button
                type="button"
                class="button"
                [attr.aria-label]="options.actionLabel + ': ' + item.label"
                (click)="ref.close(item.id)"
              >
                {{ options.actionLabel }}
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="detail">{{ options.empty }}</p>
      }
      <div class="actions">
        <button type="button" class="button pick-cancel" (click)="ref.close(null)">Cancel</button>
      </div>
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(32rem, calc(100vw - #{$space-4}));
      max-height: calc(100dvh - #{$space-4});
      position: relative;
      overflow-y: auto;
      padding: $space-4;
    }
    h2 {
      margin: 0;
    }
    .items {
      @include plain-list;
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: $space-2;
        padding: $space-2 0;
        border-top: 1px solid $color-brass-dark;
      }
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .label {
      font-family: $font-heading;
      overflow-wrap: anywhere;
    }
    .detail {
      @include muted-small;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      margin-top: $space-3;
    }
  `,
})
export class PickDialog {
  protected readonly options = inject<PickOptions>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<string | null>>(DialogRef);
}

@Injectable({ providedIn: 'root' })
export class PickDialogService {
  private readonly dialog = inject(Dialog);

  /** The picked item's id, or null (Cancel, Escape). */
  async pick(options: PickOptions): Promise<string | null> {
    const ref = this.dialog.open<string | null, PickOptions, PickDialog>(PickDialog, {
      data: options,
      ariaLabelledBy: 'pick-title',
      ariaDescribedBy: 'pick-message',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '.pick-cancel',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
