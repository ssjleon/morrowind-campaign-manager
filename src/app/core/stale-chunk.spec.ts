import { TestBed } from '@angular/core/testing';
import {
  CHUNK_RELOAD_GUARD_MS,
  CHUNK_RELOAD_KEY,
  PAGE_RELOAD,
  RELOAD_NOW,
  RELOAD_STORAGE,
  StaleChunkRecovery,
  isChunkLoadError,
} from './stale-chunk';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('isChunkLoadError', () => {
  it('recognises each browser wording', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/chunk-CjovPD0u.js',
      'error loading dynamically imported module: https://x/chunk-A.js',
      'Importing a module script failed.',
      "Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of 'text/html'",
      'Loading chunk 123 failed.',
    ]) {
      expect(isChunkLoadError(new TypeError(message))).toBe(true);
    }
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: '' })).toBe(true);
  });

  it('looks inside wrapped rejections and causes', () => {
    const inner = new TypeError('Failed to fetch dynamically imported module: /a.js');
    expect(isChunkLoadError({ rejection: inner })).toBe(true);
    expect(isChunkLoadError(new Error('wrapped', { cause: inner }))).toBe(true);
  });

  it('ignores everything else', () => {
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
    expect(isChunkLoadError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('StaleChunkRecovery', () => {
  const chunkError = new TypeError('Failed to fetch dynamically imported module: /chunk-A.js');
  let reload: ReturnType<typeof vi.fn>;
  let storage: Storage | null;
  let now: number;

  function create(): StaleChunkRecovery {
    TestBed.configureTestingModule({
      providers: [
        { provide: PAGE_RELOAD, useValue: reload },
        { provide: RELOAD_STORAGE, useValue: storage },
        { provide: RELOAD_NOW, useValue: () => now },
      ],
    });
    return TestBed.inject(StaleChunkRecovery);
  }

  beforeEach(() => {
    reload = vi.fn();
    storage = memoryStorage();
    now = 1_000_000;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it('leaves other errors alone', () => {
    const recovery = create();
    expect(recovery.handle(new Error('boom'))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(recovery.updateAvailable()).toBe(false);
  });

  it('reloads once, at the page asked for, and remembers when', () => {
    const recovery = create();
    expect(recovery.handle(chunkError, '/dashboard')).toBe(true);
    expect(reload).toHaveBeenCalledExactlyOnceWith('/dashboard');
    expect(storage!.getItem(CHUNK_RELOAD_KEY)).toBe(String(now));
    // More failures while the reload is under way do nothing.
    recovery.handle(chunkError);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the banner when it fails again soon after a reload', () => {
    storage!.setItem(CHUNK_RELOAD_KEY, String(now - 5_000));
    const recovery = create();
    recovery.handle(chunkError);
    expect(reload).not.toHaveBeenCalled();
    expect(recovery.updateAvailable()).toBe(true);
    recovery.reloadNow();
    expect(reload).toHaveBeenCalledExactlyOnceWith();
  });

  it('reloads again for a later deploy', () => {
    storage!.setItem(CHUNK_RELOAD_KEY, String(now - CHUNK_RELOAD_GUARD_MS - 1));
    const recovery = create();
    recovery.handle(chunkError);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads without sessionStorage to guard the loop', () => {
    storage = null;
    const recovery = create();
    recovery.handle(chunkError);
    expect(reload).not.toHaveBeenCalled();
    expect(recovery.updateAvailable()).toBe(true);
  });
});
