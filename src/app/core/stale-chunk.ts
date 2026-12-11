import { Injectable, InjectionToken, inject, signal } from '@angular/core';

/**
 * After a deploy, a tab that still runs the old version asks for chunk files that no
 * longer exist (every build gives them new hashed names). Hosting answers 404, and the
 * dynamic import() fails. Reloading the page fetches the new index.html and the new chunks.
 */

/** sessionStorage key: when this tab last reloaded because of a stale chunk (ms). */
export const CHUNK_RELOAD_KEY = 'app.chunkReloadAt';
/** A second failure within this time after an automatic reload shows the banner instead. */
export const CHUNK_RELOAD_GUARD_MS = 60_000;

/** Browsers word a failed dynamic import differently (Chrome, Firefox, Safari, bundlers). */
const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /expected a javascript-or-wasm module script/i,
  /loading (css )?chunk [\w-]+ failed/i,
];

/** True when the error (or one it wraps) is a failed load of a lazy chunk. */
export function isChunkLoadError(error: unknown, depth = 0): boolean {
  if (depth > 3 || typeof error !== 'object' || error === null) {
    return typeof error === 'string' && CHUNK_ERROR_PATTERNS.some((p) => p.test(error));
  }
  const e = error as { name?: unknown; message?: unknown; rejection?: unknown; cause?: unknown };
  if (e.name === 'ChunkLoadError') return true;
  if (
    typeof e.message === 'string' &&
    CHUNK_ERROR_PATTERNS.some((p) => p.test(e.message as string))
  ) {
    return true;
  }
  // Unhandled promise rejections arrive wrapped; errors may carry a cause.
  return isChunkLoadError(e.rejection, depth + 1) || isChunkLoadError(e.cause, depth + 1);
}

/** Reloads the page, at `url` when given. Replaced in tests. */
export const PAGE_RELOAD = new InjectionToken<(url?: string) => void>('PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => (url) => (url ? window.location.assign(url) : window.location.reload()),
});

/** The tab's sessionStorage, or null when the browser blocks it. Replaced in tests. */
export const RELOAD_STORAGE = new InjectionToken<Storage | null>('RELOAD_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  },
});

/** Clock for the reload guard. Replaced in tests. */
export const RELOAD_NOW = new InjectionToken<() => number>('RELOAD_NOW', {
  providedIn: 'root',
  factory: () => () => Date.now(),
});

@Injectable({ providedIn: 'root' })
export class StaleChunkRecovery {
  private readonly reload = inject(PAGE_RELOAD);
  private readonly storage = inject(RELOAD_STORAGE);
  private readonly now = inject(RELOAD_NOW);
  private reloading = false;

  /** Shown by the app shell: "A new version of the app is available" with a Reload button. */
  readonly updateAvailable = signal(false);

  /**
   * Call with any error. Returns false (and does nothing) when it isn't a chunk load error.
   * Otherwise reloads the page once (at `url`, the page the user was going to); a second
   * failure within CHUNK_RELOAD_GUARD_MS, or no sessionStorage to guard with, shows the
   * banner instead, so the page never reloads in a loop.
   */
  handle(error: unknown, url?: string): boolean {
    if (!isChunkLoadError(error)) return false;
    if (this.reloading) return true;
    if (this.mayReload()) {
      this.reloading = true;
      console.warn('A newer version of the app was deployed; reloading.', error);
      this.reload(url);
    } else {
      console.error('Loading part of the app failed again after a reload.', error);
      this.updateAvailable.set(true);
    }
    return true;
  }

  /** The banner's button: a plain reload, no guard. */
  reloadNow(): void {
    this.reloading = true;
    this.reload();
  }

  private mayReload(): boolean {
    if (!this.storage) return false;
    try {
      const last = Number(this.storage.getItem(CHUNK_RELOAD_KEY));
      const now = this.now();
      if (last && now - last < CHUNK_RELOAD_GUARD_MS) return false;
      this.storage.setItem(CHUNK_RELOAD_KEY, String(now));
      return true;
    } catch {
      return false;
    }
  }
}
