import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { createGlobalPositionStrategy } from '@angular/cdk/overlay';
import { Component, inject, Injectable, Injector } from '@angular/core';
import { EnemyBlock } from '../campaigns/stat-block';
import { StatBlockView } from './stat-block';

/**
 * A Bestiary stat block, read only (the Bestiary search and the prepared encounter editor):
 * no Health tracking and no rolls. Full screen on phones, a panel on the right from tablets
 * up. Escape or Close shuts it; the CDK puts focus back where it was.
 */
@Component({
  selector: 'app-stat-block-dialog',
  imports: [StatBlockView],
  template: `
    <div class="panel">
      <div class="bar">
        <button type="button" class="small" id="stat-block-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the stat block</span>
        </button>
      </div>
      <app-stat-block [block]="block" headingId="stat-block-title" />
    </div>
  `,
  styleUrl: './side-panel.scss',
})
export class StatBlockDialog {
  protected readonly ref = inject(DialogRef);
  protected readonly block = inject<EnemyBlock>(DIALOG_DATA);
}

/** The dialog's settings, shared with the DM screen's live version. */
export function sidePanelConfig(injector: Injector) {
  return {
    ariaLabelledBy: 'stat-block-title',
    backdropClass: 'app-dialog-backdrop',
    positionStrategy: createGlobalPositionStrategy(injector).top('0').right('0'),
    maxWidth: '100vw',
  };
}

@Injectable({ providedIn: 'root' })
export class StatBlockDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);

  open(block: EnemyBlock): void {
    this.dialog.open(StatBlockDialog, {
      ...sidePanelConfig(this.injector),
      data: block,
      autoFocus: '#stat-block-close',
    });
  }
}
