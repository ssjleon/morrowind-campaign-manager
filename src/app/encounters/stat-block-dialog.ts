import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { createGlobalPositionStrategy } from '@angular/cdk/overlay';
import { Component, computed, inject, Injectable, Injector, signal } from '@angular/core';
import { EnemyBlock } from '../campaigns/stat-block';
import { BestiaryService } from './bestiary.service';
import { RaceSelect } from './race-select';
import { StatBlockView } from './stat-block';

interface StatBlockDialogData {
  block: EnemyBlock;
  chooseRace: boolean;
}

/**
 * A Bestiary stat block, read only (the Bestiary search and the prepared encounter editor):
 * no Health tracking and no rolls. From the search, an NPC template can be looked at with a race.
 * Full screen on phones, a panel on the right from tablets
 * up. Escape or Close shuts it; the CDK puts focus back where it was.
 */
@Component({
  selector: 'app-stat-block-dialog',
  imports: [RaceSelect, StatBlockView],
  template: `
    <div class="panel">
      <div class="bar">
        <button type="button" class="small" id="stat-block-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the stat block</span>
        </button>
      </div>
      @if (data.chooseRace) {
        <app-race-select [key]="key()" [of]="data.block.name" (keyChange)="key.set($event)" />
      }
      <app-stat-block [block]="block()" headingId="stat-block-title" />
    </div>
  `,
  styleUrl: './side-panel.scss',
})
export class StatBlockDialog {
  protected readonly ref = inject(DialogRef);
  protected readonly data = inject<StatBlockDialogData>(DIALOG_DATA);
  private readonly bestiary = inject(BestiaryService);
  protected readonly key = signal(this.data.block.key);
  protected readonly block = computed(() =>
    this.key() === this.data.block.key
      ? this.data.block
      : (this.bestiary.block(this.key()) ?? this.data.block),
  );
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

  /** `chooseRace`: an NPC template's race can be changed here (only what is shown). */
  open(block: EnemyBlock, chooseRace = false): void {
    this.dialog.open(StatBlockDialog, {
      ...sidePanelConfig(this.injector),
      data: { block, chooseRace } satisfies StatBlockDialogData,
      autoFocus: '#stat-block-close',
    });
  }
}
