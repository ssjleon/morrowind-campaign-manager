import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { SheetStore } from './sheet-store';

export type DrawerId = 'log' | 'initiative';

/** The id of the header button that opens a drawer (focus goes back to it on close). */
export const drawerToggleId = (id: DrawerId) => `drawer-toggle-${id}`;

/**
 * Which drawer (journal or initiative) is open, and how many entries each has that the
 * player hasn't seen. Provided by the page: the header has the buttons, `app-sheet-drawers`
 * the drawers. Only one drawer is open at a time.
 */
@Injectable()
export class DrawerState {
  private readonly store = inject(SheetStore);
  readonly open = signal<DrawerId | null>(null);

  readonly log = computed(() => this.store.log());
  readonly tracker = computed(() => this.store.initiative());
  readonly entries = computed(() => this.log().entries());
  readonly order = computed(() => this.tracker().entries());

  /** Ids already seen per drawer; null until the first entries arrive. */
  private readonly seen = signal<Record<DrawerId, ReadonlySet<string> | null>>({
    log: null,
    initiative: null,
  });

  readonly unread = computed(() => ({
    log: this.countNew('log', this.entries()),
    initiative: this.countNew('initiative', this.order()),
  }));

  constructor() {
    // What is already there when the sheet opens isn't new; what is in an open drawer is seen.
    effect(() => {
      const open = this.open();
      const lists = { log: this.entries(), initiative: this.order() };
      const ready = {
        log: this.log().state() === 'ready',
        initiative: this.tracker().state() === 'ready',
      };
      const seen = this.seen();
      for (const id of ['log', 'initiative'] as const) {
        if (ready[id] && (seen[id] === null || open === id)) this.markSeen(id, lists[id]);
      }
    });
  }

  private countNew(id: DrawerId, list: { id: string }[]): number {
    const seen = this.seen()[id];
    return seen ? list.filter((e) => !seen.has(e.id)).length : 0;
  }

  private markSeen(id: DrawerId, list: { id: string }[]): void {
    const current = this.seen()[id];
    if (current && list.every((e) => current.has(e.id))) return;
    this.seen.update((all) => ({ ...all, [id]: new Set(list.map((e) => e.id)) }));
  }

  toggle(id: DrawerId): void {
    this.open.update((current) => (current === id ? null : id));
  }

  /** Closes the open drawer and puts focus back on its button. */
  close(): void {
    const open = this.open();
    if (!open) return;
    this.open.set(null);
    document.getElementById(drawerToggleId(open))?.focus();
  }
}
