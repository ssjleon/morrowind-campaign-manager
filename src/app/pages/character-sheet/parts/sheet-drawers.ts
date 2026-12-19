import { reportWriteError } from '../../../core/firestore-errors';
import { Component, computed, inject } from '@angular/core';
import { publicName } from '../../../campaigns/initiative-order';
import { DrawerState } from '../drawer-state';
import { SheetStore } from '../sheet-store';

const TIME = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

/**
 * The journal and initiative drawers: from the right edge on wide screens and from the
 * bottom on phones, closed at first. Their buttons (with the unread badges) are in the
 * header bar; `DrawerState` holds which one is open. Not modal: the sheet stays usable
 * while one is open. Escape or Close shuts it and puts focus back on its button.
 */
@Component({
  selector: 'app-sheet-drawers',
  templateUrl: './sheet-drawers.html',
  styleUrl: './sheet-drawers.scss',
  host: { '(document:keydown.escape)': 'drawers.close()' },
})
export class SheetDrawers {
  protected readonly store = inject(SheetStore);
  protected readonly drawers = inject(DrawerState);
  protected readonly open = this.drawers.open;
  protected readonly log = this.drawers.log;
  protected readonly tracker = this.drawers.tracker;
  protected readonly entries = this.drawers.entries;
  protected readonly order = this.drawers.order;

  /** The character's own entry in the order, if they are in it. */
  protected readonly mine = computed(() => {
    const id = this.store.character()?.id;
    return this.order().find((e) => e.id === id) ?? null;
  });

  /** The order as players see it: hidden enemies are "Enemy" / "Enemy 2". */
  protected readonly rows = computed(() => {
    const list = this.order();
    const id = this.store.character()?.id;
    return list.map((e) => ({
      id: e.id,
      value: e.value,
      label: publicName(e, list),
      mine: e.id === id,
      dmSet: e.kind === 'character' && e.dmSet,
    }));
  });

  protected close(): void {
    this.drawers.close();
  }

  protected time(date: Date | null): string {
    return date ? TIME.format(date) : 'now';
  }

  protected async leave(): Promise<void> {
    const id = this.store.character()?.id;
    if (!id) return;
    try {
      await this.tracker().leave(id);
      void this.store.writeLog({
        kind: 'initiative',
        text: 'Left the initiative order',
        detail: null,
        flag: null,
      });
    } catch (error) {
      const reason = reportWriteError('Leaving the initiative order', error);
      this.store.notice.set(`Couldn't leave the initiative order: ${reason}`);
    }
  }
}
