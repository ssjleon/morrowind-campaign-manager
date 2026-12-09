import { reportWriteError } from '../../../core/firestore-errors';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { SheetStore } from '../sheet-store';

type DrawerId = 'log' | 'initiative';

const TIME = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

/**
 * The combat log and initiative drawers: docked at the right edge on wide screens and at
 * the bottom on phones, collapsed at first. A badge counts entries added since the drawer
 * was last open. Not modal: the sheet stays usable while one is open.
 */
@Component({
  selector: 'app-sheet-drawers',
  templateUrl: './sheet-drawers.html',
  styleUrl: './sheet-drawers.scss',
  host: { '(document:keydown.escape)': 'close()' },
})
export class SheetDrawers {
  protected readonly store = inject(SheetStore);
  protected readonly open = signal<DrawerId | null>(null);
  private readonly toggles = viewChildren<ElementRef<HTMLButtonElement>>('toggleButton');

  protected readonly log = computed(() => this.store.log());
  protected readonly tracker = computed(() => this.store.initiative());
  protected readonly entries = computed(() => this.log().entries());
  protected readonly order = computed(() => this.tracker().entries());

  /** Ids already seen per drawer; null until the first entries arrive. */
  private readonly seen = signal<Record<DrawerId, ReadonlySet<string> | null>>({
    log: null,
    initiative: null,
  });

  protected readonly unread = computed(() => ({
    log: this.countNew('log', this.entries()),
    initiative: this.countNew('initiative', this.order()),
  }));

  /** The character's own entry in the tracker, if they joined. */
  protected readonly mine = computed(() => {
    const id = this.store.character()?.id;
    return this.order().find((e) => e.characterId === id) ?? null;
  });

  constructor() {
    // What is already there when the sheet opens isn't new; what is in an open drawer is seen.
    effect(() => {
      const open = this.open();
      const lists = { log: this.entries(), initiative: this.order() };
      const ready = { log: this.log().state() === 'ready', initiative: true };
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

  protected toggle(id: DrawerId): void {
    this.open.update((current) => (current === id ? null : id));
  }

  protected close(): void {
    const open = this.open();
    if (!open) return;
    this.open.set(null);
    this.toggles()
      .find((t) => t.nativeElement.dataset['drawer'] === open)
      ?.nativeElement.focus();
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
