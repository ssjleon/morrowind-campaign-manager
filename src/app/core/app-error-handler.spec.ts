import { TestBed } from '@angular/core/testing';
import { AppErrorHandler, isAbortError } from './app-error-handler';
import { PAGE_RELOAD, RELOAD_STORAGE } from './stale-chunk';

describe('AppErrorHandler', () => {
  let reload: ReturnType<typeof vi.fn>;
  let handler: AppErrorHandler;

  beforeEach(() => {
    reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        AppErrorHandler,
        { provide: PAGE_RELOAD, useValue: reload },
        { provide: RELOAD_STORAGE, useValue: null },
      ],
    });
    handler = TestBed.inject(AppErrorHandler);
  });

  it('recognises AbortErrors only', () => {
    expect(isAbortError(new DOMException('signal is aborted without reason', 'AbortError'))).toBe(
      true,
    );
    expect(isAbortError(new Error('boom'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('does not log cancellations, but logs real errors', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    handler.handleError(new DOMException('signal is aborted without reason', 'AbortError'));
    expect(spy).not.toHaveBeenCalled();
    handler.handleError(new Error('boom'));
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('hands failed chunk loads to StaleChunkRecovery', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    handler.handleError(new TypeError('Failed to fetch dynamically imported module: /chunk-A.js'));
    // No storage to guard a reload with: the banner, logged once by the recovery itself.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toContain('failed again');
    expect(reload).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
