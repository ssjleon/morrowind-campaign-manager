import { ErrorHandler, Injectable } from '@angular/core';

/**
 * True for an AbortError: something was cancelled on purpose (a request or a wait whose
 * AbortController was aborted, e.g. when a dialog or popover closes and its work stops).
 * "signal is aborted without reason" is the browser's text for abort() called with no
 * reason. A cancellation is not a failure, so it shouldn't be reported as one.
 */
export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: unknown }).name === 'AbortError'
  );
}

/**
 * Angular's ErrorHandler receives every uncaught error, and (through
 * provideBrowserGlobalErrorListeners) every unhandled promise rejection, and logs it as
 * "ERROR ...". This one skips cancellations and hands everything else to the default.
 */
@Injectable()
export class AppErrorHandler extends ErrorHandler {
  override handleError(error: unknown): void {
    if (isAbortError(error)) return;
    super.handleError(error);
  }
}
