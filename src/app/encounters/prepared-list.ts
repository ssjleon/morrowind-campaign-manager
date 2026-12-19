import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { copyOf, duplicateName } from '../campaigns/prepared-encounters';
import { reportWriteError, withTimeout } from '../core/firestore-errors';
import { PreparedEncounter, PreparedEncounterData, WithId } from '../models';
import { PreparedBackend, PreparedPlace } from '../services/prepared-backend';

/**
 * One list of prepared encounters, live (provided by the page): a campaign's, on the DM
 * screen, or the DM's library, on /encounters. Create, edit, duplicate, delete, and copy into
 * another place (Copy to campaign, Save to library, From library…). Copies are new
 * documents, so editing one never changes the other. One action at a time; failures say why.
 */
@Injectable()
export class PreparedList {
  private readonly backend = inject(PreparedBackend);
  private stop: (() => void) | null = null;
  private place: PreparedPlace | null = null;

  private readonly all = signal<WithId<PreparedEncounter>[]>([]);
  /** By name (accents and case ignored by the locale). */
  readonly items = computed(() =>
    [...this.all()].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
  );
  readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  /** The action running ('save', 'duplicate:<id>', 'delete:<id>', 'copy:<id>'). */
  readonly busy = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly status = signal<string | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop?.());
  }

  open(place: PreparedPlace): void {
    this.stop?.();
    this.place = place;
    this.state.set('loading');
    this.stop = this.backend.watch(
      place,
      (list) => {
        this.all.set(list);
        this.state.set('ready');
      },
      () => this.state.set('error'),
    );
  }

  byId(id: string): WithId<PreparedEncounter> | undefined {
    return this.all().find((p) => p.id === id);
  }

  /**
   * Saves the editor's data: a new encounter (id null) or changes to one. Returns null when
   * saved, else why not (the editor stays open and shows it).
   */
  async save(id: string | null, data: PreparedEncounterData): Promise<string | null> {
    const problem = await this.run(
      'save',
      id ? 'Saving the encounter' : 'Creating the encounter',
      async () => {
        if (id) await this.backend.update(this.place!, id, data);
        else await this.backend.create(this.place!, data);
        this.status.set(`${data.name} was saved.`);
      },
    );
    return problem;
  }

  async duplicate(item: WithId<PreparedEncounter>): Promise<boolean> {
    const name = duplicateName(item.name);
    const problem = await this.run(`duplicate:${item.id}`, 'Duplicating', async () => {
      await this.backend.create(this.place!, copyOf(item, name));
      this.status.set(`${name} was created.`);
    });
    return problem === null;
  }

  async remove(item: WithId<PreparedEncounter>): Promise<boolean> {
    const problem = await this.run(`delete:${item.id}`, 'Deleting', async () => {
      await this.backend.delete(this.place!, item.id);
      this.status.set(`${item.name} was deleted.`);
    });
    return problem === null;
  }

  /** Copies one into another place (`label`: "your library", "The Red Year"). */
  async copyTo(
    target: PreparedPlace,
    item: PreparedEncounterData & { id?: string },
    label: string,
  ): Promise<boolean> {
    const problem = await this.run(`copy:${item.id ?? ''}`, 'Copying', async () => {
      await this.backend.create(target, copyOf(item));
      this.status.set(`${item.name} was copied to ${label}.`);
    });
    return problem === null;
  }

  /** One action at a time; returns null when it worked, else the reason (also shown). */
  private async run(key: string, context: string, action: () => Promise<void>) {
    if (this.busy()) return 'Another change is still being saved.';
    if (!this.place) return 'Not loaded yet.';
    this.busy.set(key);
    this.error.set(null);
    this.status.set(null);
    try {
      await withTimeout(action());
      return null;
    } catch (error) {
      const message = `${context} didn't work: ${reportWriteError(context, error)}`;
      this.error.set(message);
      return message;
    } finally {
      this.busy.set(null);
    }
  }
}
