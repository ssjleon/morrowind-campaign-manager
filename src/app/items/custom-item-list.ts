import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { duplicateName } from '../campaigns/prepared-encounters';
import { AuthService } from '../core/auth.service';
import { reportWriteError, withTimeout } from '../core/firestore-errors';
import { CustomItem, SavedCustomItem, WithId } from '../models';
import { CustomItemBackend } from '../services/custom-item-backend';

/**
 * The DM's library of custom items, live (provided by /items and by the dialogs that use it).
 * Offers hold copies, so changing or deleting one here never changes what a player has.
 * One action at a time; failures say why.
 */
@Injectable()
export class CustomItemList {
  private readonly backend = inject(CustomItemBackend);
  private readonly auth = inject(AuthService);
  private stop: (() => void) | null = null;

  private readonly all = signal<WithId<SavedCustomItem>[]>([]);
  readonly items = computed(() =>
    [...this.all()].sort(
      (a, b) => a.item.name.localeCompare(b.item.name) || (a.id < b.id ? -1 : 1),
    ),
  );
  readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly status = signal<string | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop?.());
  }

  open(uid: string): void {
    this.stop?.();
    this.state.set('loading');
    this.stop = this.backend.watch(
      uid,
      (list) => {
        this.all.set(list);
        this.state.set('ready');
      },
      () => this.state.set('error'),
    );
  }

  /** A new item (id null) or changes to one; null when saved, else why not. */
  save(id: string | null, item: CustomItem): Promise<string | null> {
    return this.run('Saving the item', `${item.name} was saved.`, (uid) =>
      id ? this.backend.update(uid, id, item) : this.backend.create(uid, item),
    );
  }

  duplicate({ item }: SavedCustomItem): Promise<string | null> {
    const name = duplicateName(item.name);
    return this.run('Duplicating the item', `${name} was created.`, (uid) =>
      this.backend.create(uid, { ...item, name }),
    );
  }

  remove({ id, item }: WithId<SavedCustomItem>): Promise<string | null> {
    return this.run('Deleting the item', `${item.name} was deleted.`, (uid) =>
      this.backend.delete(uid, id),
    );
  }

  private async run(context: string, done: string, action: (uid: string) => Promise<unknown>) {
    const uid = this.auth.user()?.uid;
    if (!uid) return 'Sign in first.';
    if (this.busy()) return 'Another change is still being saved.';
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      await withTimeout(action(uid));
      this.status.set(done);
      return null;
    } catch (error) {
      const message = `${context} didn't work: ${reportWriteError(context, error)}`;
      this.error.set(message);
      return message;
    } finally {
      this.busy.set(false);
    }
  }
}
