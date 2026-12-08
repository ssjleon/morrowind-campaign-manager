import { signal } from '@angular/core';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export const SAVE_DEBOUNCE_MS = 1000;
/** A save still running after this shows "Couldn't save, retrying" (offline writes wait). */
export const SLOW_SAVE_MS = 10_000;
export const RETRY_BASE_MS = 2000;
export const RETRY_MAX_MS = 30_000;

/**
 * Debounced autosave, the same behaviour as the creation DraftStore: a change is saved
 * 1 s after the last one, one save at a time, always the latest state; a failed save is
 * retried after 2, 4, 8 ... 30 s. `save` writes whatever the state is when it runs.
 */
export class Autosaver {
  private readonly status = signal<SaveState>('idle');
  readonly state = this.status.asReadonly();
  private dirty = false;
  private saving: Promise<void> | null = null;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly save: () => Promise<void>) {}

  /** Something changed: save it soon. */
  touch(): void {
    this.dirty = true;
    this.schedule(SAVE_DEBOUNCE_MS);
  }

  /** Saves now (and waits), e.g. before leaving the page. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    await this.run();
    await this.saving;
  }

  hasUnsavedChanges(): boolean {
    return this.dirty || this.saving !== null || this.status() === 'error';
  }

  destroy(): void {
    clearTimeout(this.timer);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run(): Promise<void> {
    // A running save calls run() again when it ends if more changes came in meanwhile.
    if (this.saving || !this.dirty) return;
    this.dirty = false;
    this.status.set('saving');
    const slow = setTimeout(() => this.status.set('error'), SLOW_SAVE_MS);
    this.saving = this.save();
    try {
      await this.saving;
      this.failures = 0;
      this.status.set('saved');
    } catch {
      this.dirty = true;
      this.failures++;
      this.status.set('error');
      this.schedule(Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.failures - 1)));
      return;
    } finally {
      clearTimeout(slow);
      this.saving = null;
    }
    if (this.dirty) await this.run();
  }
}
