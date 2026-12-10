import { AppErrorHandler, isAbortError } from './app-error-handler';

describe('AppErrorHandler', () => {
  it('recognises AbortErrors only', () => {
    expect(isAbortError(new DOMException('signal is aborted without reason', 'AbortError'))).toBe(
      true,
    );
    expect(isAbortError(new Error('boom'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('does not log cancellations, but logs real errors', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = new AppErrorHandler();
    handler.handleError(new DOMException('signal is aborted without reason', 'AbortError'));
    expect(spy).not.toHaveBeenCalled();
    handler.handleError(new Error('boom'));
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
