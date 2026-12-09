import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth.service';
import { CreationChoices, DraftToSave, NewCharacter } from '../../models';
import { CharacterBackend } from '../../services/character-backend';
import { reportWriteError, SLOW_WRITE_MESSAGE, withTimeout } from '../../core/firestore-errors';
import { emptyChoices } from './logic/creation-data';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/** Wait this long after the last change before saving, so typing doesn't save every key. */
export const SAVE_DEBOUNCE_MS = 1000;
/** A save that takes longer than this shows "Couldn't save, retrying" (e.g. offline). */
export const SLOW_SAVE_MS = 10_000;
/** Retry delays after a failed save: 2 s, 4 s, 8 s ... up to 30 s. */
export const RETRY_BASE_MS = 2000;
export const RETRY_MAX_MS = 30_000;

/** What load() found. */
export type LoadResult = 'draft' | 'active' | 'missing';

/**
 * Holds the character being created and keeps its Firestore draft up to date.
 *
 * - Before the first Next there is no document: changes stay in memory.
 * - start() creates the draft; after that every patch() is saved 1 s after the last change.
 * - Only one save runs at a time, and it always sends the latest choices. A failed save is
 *   retried with growing delays.
 *
 * Firestore note: while offline, a write doesn't fail. The SDK queues it and the promise
 * settles once the server confirms it. So a save still running after SLOW_SAVE_MS is shown
 * as "Couldn't save, retrying" and left to the SDK, instead of being sent a second time.
 *
 * Provided by the wizard page (not root), so each visit starts fresh.
 */
@Injectable()
export class DraftStore {
  private readonly backend = inject(CharacterBackend);
  private readonly auth = inject(AuthService);

  private readonly state = signal<CreationChoices>(emptyChoices());
  readonly choices = this.state.asReadonly();

  private readonly draftId = signal<string | null>(null);
  /** The Firestore document id, once the draft exists. */
  readonly id = this.draftId.asReadonly();

  private readonly saveStatus = signal<SaveState>('idle');
  readonly saveState = this.saveStatus.asReadonly();
  private readonly lastError = signal<string | null>(null);
  /** Why the last save failed (shown next to "Couldn't save"); null after a success. */
  readonly saveError = this.lastError.asReadonly();

  /** Changes made before the draft exists (warn before leaving). */
  private touched = false;
  /** Changes not sent yet. */
  private dirty = false;
  private saving: Promise<void> | null = null;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private finishing = false;
  private finished = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** Changes some choices; saved automatically once the draft exists. */
  patch(changes: Partial<CreationChoices>): void {
    if (this.finished) return;
    this.state.update((c) => ({ ...c, ...changes }));
    this.touched = true;
    if (this.draftId()) {
      this.dirty = true;
      this.schedule(SAVE_DEBOUNCE_MS);
    }
  }

  /**
   * Opens an existing draft. Returns 'missing' when there is no such document or it isn't
   * the user's (Firestore rules answer both with permission-denied). Other errors (e.g.
   * network) are thrown, so the page can offer Retry.
   */
  async load(id: string): Promise<LoadResult> {
    let found;
    try {
      found = await this.backend.get(id);
    } catch (error) {
      if ((error as { code?: string }).code === 'permission-denied') return 'missing';
      throw error;
    }
    // A character being deleted is as good as gone.
    if (!found || found.status === 'deleting') return 'missing';
    if (found.status === 'active') return 'active';

    // Copy only the choice fields, with defaults for any that are missing.
    const empty = emptyChoices();
    const choices = Object.fromEntries(
      (Object.keys(empty) as (keyof CreationChoices)[]).map((key) => [
        key,
        found[key] ?? empty[key],
      ]),
    ) as unknown as CreationChoices;
    this.state.set(choices);
    this.draftId.set(id);
    this.saveStatus.set('saved');
    return 'draft';
  }

  /**
   * Creates the draft document from the current choices (on the first Next) and returns
   * its id. The id is known before the write finishes, so the page can update the URL
   * straight away; if the write fails it is retried like any other save.
   */
  async start(): Promise<string> {
    const existing = this.draftId();
    if (existing) return existing;
    const id = await this.backend.newId();
    this.draftId.set(id);
    this.dirty = true;
    void this.save();
    return id;
  }

  /** Sends any pending change now instead of waiting for the debounce. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    await this.save();
    await this.saving;
  }

  /**
   * Replaces the draft with the finished character. Waits for any running save first, so
   * a late draft save can't overwrite the finished character. Throws if the write fails
   * (the page shows the error; the draft is kept and nothing is lost).
   */
  async finish(character: NewCharacter): Promise<void> {
    // Blocks draft saves from here on, including retries scheduled by a save still running.
    this.finishing = true;
    clearTimeout(this.timer);
    await this.saving?.catch(() => {});
    const id = this.draftId() ?? (await this.backend.newId());
    this.draftId.set(id);
    this.saveStatus.set('saving');
    try {
      // A timeout, so "Creating…" can't wait forever (offline writes don't fail).
      await withTimeout(this.backend.saveNewCharacter(id, character));
    } catch (error) {
      // The write may have gone through anyway (e.g. it was only slow): then it's done.
      if (!(await this.isActive(id))) {
        this.finishing = false;
        this.saveStatus.set('error');
        this.lastError.set(reportWriteError('Creating the character', error));
        if (this.dirty) this.schedule(SAVE_DEBOUNCE_MS);
        throw error;
      }
    }
    this.finished = true;
    this.dirty = false;
    this.touched = false;
    this.saveStatus.set('saved');
  }

  private async isActive(id: string): Promise<boolean> {
    try {
      return (await withTimeout(this.backend.get(id), 5000))?.status === 'active';
    } catch {
      return false;
    }
  }

  /** True when leaving now would lose something. */
  hasUnsavedChanges(): boolean {
    if (this.finished) return false;
    if (!this.draftId()) return this.touched;
    return this.dirty || this.saving !== null || this.saveStatus() === 'error';
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), delay);
  }

  private async save(): Promise<void> {
    const id = this.draftId();
    // A running save calls save() again when it ends if more changes came in meanwhile.
    if (this.saving || !this.dirty || !id || this.finishing || this.finished) return;

    this.dirty = false;
    this.saveStatus.set('saving');
    const slow = setTimeout(() => {
      console.warn(`[firestore] Saving the draft: no answer after ${SLOW_SAVE_MS / 1000} s`);
      this.lastError.set(SLOW_WRITE_MESSAGE);
      this.saveStatus.set('error');
    }, SLOW_SAVE_MS);
    this.saving = this.backend.saveDraft(id, this.toDraft());

    try {
      await this.saving;
      this.failures = 0;
      this.lastError.set(null);
      this.saveStatus.set('saved');
    } catch (error) {
      this.lastError.set(reportWriteError('Saving the draft', error));
      this.dirty = true;
      this.failures++;
      this.saveStatus.set('error');
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.failures - 1));
      this.schedule(delay);
      return;
    } finally {
      clearTimeout(slow);
      this.saving = null;
    }
    if (this.dirty) await this.save();
  }

  private toDraft(): DraftToSave {
    const ownerId = this.auth.user()?.uid;
    if (!ownerId) throw new Error('DraftStore: no signed-in user');
    return { ...this.state(), status: 'draft', ownerId, campaignId: null };
  }
}
