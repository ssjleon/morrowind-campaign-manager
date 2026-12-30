import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable } from '@angular/core';
import { ArmoryView } from './armory-view';

/**
 * The view-only Armory over the DM screen, so the session stays open under it. Full screen on
 * phones. Escape or Close shuts it; the CDK puts focus back on the button that opened it.
 */
@Component({
  selector: 'app-armory-dialog',
  imports: [ArmoryView],
  template: `
    <div class="dialog">
      <div class="bar">
        <h2 id="armory-title">Armory</h2>
        <button type="button" class="small" id="armory-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the Armory</span>
        </button>
      </div>
      <app-armory-view />
    </div>
  `,
  styleUrl: './item-dialog.scss',
  styles: `
    @use 'tokens' as *;
    // No padding at the top: the bar sticks to the edge, so nothing scrolls past above it.
    .dialog {
      padding-top: 0;
    }
    .bar {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: $space-2;
      margin-bottom: $space-3;
      padding: $space-3 0 $space-2;
      background: $color-panel;
      border-bottom: 1px solid $color-brass-dark;
    }
    h2 {
      margin: 0;
    }
  `,
})
export class ArmoryDialog {
  protected readonly ref = inject(DialogRef);
}

@Injectable({ providedIn: 'root' })
export class ArmoryDialogService {
  private readonly dialog = inject(Dialog);

  open(): void {
    this.dialog.open(ArmoryDialog, {
      ariaLabelledBy: 'armory-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#armory-close',
    });
  }
}
