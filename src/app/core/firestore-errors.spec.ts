import {
  BLOCKED_DATABASE_MESSAGE,
  firestoreErrorCode,
  reportWriteError,
  withTimeout,
  WriteTimeoutError,
  writeErrorMessage,
} from './firestore-errors';

describe('firestore errors', () => {
  it('reads the code from Firestore and Auth errors', () => {
    expect(firestoreErrorCode({ code: 'permission-denied' })).toBe('permission-denied');
    expect(firestoreErrorCode(new Error('x'))).toBe('unknown');
    expect(firestoreErrorCode(null)).toBe('unknown');
  });

  it('gives a specific message per code', () => {
    expect(writeErrorMessage({ code: 'permission-denied' })).toContain('permission denied');
    expect(writeErrorMessage({ code: 'unavailable' })).toBe(BLOCKED_DATABASE_MESSAGE);
    expect(writeErrorMessage(new WriteTimeoutError(15_000))).toContain("didn't answer");
    expect(writeErrorMessage({ code: 'aborted' })).toContain('(aborted)');
  });

  it('reports a fetch blocked by the browser as blocked', () => {
    expect(writeErrorMessage(new TypeError('Failed to fetch'))).toBe(BLOCKED_DATABASE_MESSAGE);
  });

  it('says offline first when the browser is offline', () => {
    expect(writeErrorMessage({ code: 'unavailable' }, false)).toContain("You're offline");
  });

  it('logs the code and message to the console', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    reportWriteError('Saving', { code: 'permission-denied', message: 'Missing permissions' });
    expect(spy.mock.calls[0][0]).toBe(
      '[firestore] Saving failed: permission-denied: Missing permissions',
    );
    spy.mockRestore();
  });

  describe('withTimeout', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('passes the result through', async () => {
      await expect(withTimeout(Promise.resolve(3), 100)).resolves.toBe(3);
    });

    it('rejects with a timeout error when nothing comes back', async () => {
      const pending = withTimeout(new Promise(() => {}), 100);
      const check = expect(pending).rejects.toMatchObject({ code: 'timeout' });
      vi.advanceTimersByTime(100);
      await check;
    });

    it('passes the error through', async () => {
      const error = { code: 'permission-denied' };
      await expect(withTimeout(Promise.reject(error), 100)).rejects.toBe(error);
    });
  });
});
