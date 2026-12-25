/**
 * Turning Firestore write errors into something a player can act on, and making sure
 * the real error reaches the console. Pure: no Firebase import (the error code is a
 * string on the error object), so it stays out of the first download.
 */

/** How long a write may take before the button gives up waiting. */
export const WRITE_TIMEOUT_MS = 15_000;

/** The error withTimeout() rejects with. Its code is 'timeout'. */
export class WriteTimeoutError extends Error {
  readonly code = 'timeout';
  constructor(ms: number) {
    super(`No answer from the database after ${ms / 1000} s`);
    this.name = 'WriteTimeoutError';
  }
}

/**
 * Rejects with WriteTimeoutError when `promise` hasn't settled after `ms`.
 *
 * Offline, a Firestore write doesn't fail: it waits (and the SDK sends it once the
 * connection is back). Without a timeout a "Creating…" button would wait forever.
 * The write itself is not cancelled, so it may still go through later.
 */
export function withTimeout<T>(promise: Promise<T>, ms = WRITE_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new WriteTimeoutError(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** An inventory write to a document that is gone (traded, or used up in another tab). */
export class ItemGoneError extends Error {
  readonly code = 'item-gone';
  constructor() {
    super('The inventory document no longer exists');
    this.name = 'ItemGoneError';
  }
}

export const ITEM_GONE_MESSAGE = 'This item is no longer in your inventory';

/** Shown when the browser (Brave Shields, an ad blocker) stopped a database request. */
export const BLOCKED_DATABASE_MESSAGE =
  "Your browser's shields or an ad blocker blocked the database. Allow this site and try again.";

/** The Firestore error code ('permission-denied', 'unavailable'...), or 'unknown'. */
export function firestoreErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    // The SDK's codes have no prefix; Auth's look like 'auth/...'. Keep both as they are.
    if (typeof code === 'string' && code) return code;
  }
  return 'unknown';
}

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/**
 * A specific message for the page. `online` is navigator.onLine: when the browser says
 * it is online but the database can't be reached, an extension is the usual culprit.
 */
export function writeErrorMessage(error: unknown, online = true): string {
  const code = firestoreErrorCode(error);
  if (!online) return "You're offline. Reconnect and try again.";
  // A raw fetch failure without a Firestore code: the request was blocked.
  if (
    code === 'unknown' &&
    /failed to fetch|networkerror|load failed|err_blocked_by_client/i.test(rawMessage(error))
  ) {
    return BLOCKED_DATABASE_MESSAGE;
  }
  switch (code) {
    case 'item-gone':
      return ITEM_GONE_MESSAGE;
    case 'permission-denied':
      return 'The database refused this change (permission denied). Reload the page and try again; if it keeps happening, the details are in the browser console.';
    case 'unauthenticated':
      return 'Your sign-in has expired. Sign in again and try once more.';
    // Online but unreachable: almost always Brave Shields or an ad / tracker blocker
    // stopping the requests to firestore.googleapis.com.
    case 'unavailable':
      return BLOCKED_DATABASE_MESSAGE;
    case 'timeout':
      return "The database didn't answer in time. Check your connection, or allow this site in your browser's shields or ad blocker, and try again.";
    case 'resource-exhausted':
      return 'The database is busy right now. Wait a moment and try again.';
    case 'not-found':
      return 'This no longer exists. Reload the page.';
    default:
      return `Something went wrong (${code}). The details are in the browser console.`;
  }
}

/** Logs the real error code and message, so a refused write is never silent. */
export function logWriteError(context: string, error: unknown): void {
  console.error(
    `[firestore] ${context} failed: ${firestoreErrorCode(error)}: ${rawMessage(error)}`,
    error,
  );
}

/** Shown while a write has been waiting longer than the slow-save limit. */
export const SLOW_WRITE_MESSAGE =
  "The database hasn't answered yet: you may be offline, or your browser's shields or an ad blocker may be blocking it. Allow this site if so.";

/** Logs the error and returns the message to show. */
export function reportWriteError(context: string, error: unknown): string {
  logWriteError(context, error);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  return writeErrorMessage(error, online);
}
