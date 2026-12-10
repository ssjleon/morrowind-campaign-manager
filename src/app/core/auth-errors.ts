/** The `code` of a Firebase error (e.g. 'auth/wrong-password'), or '' for other errors. */
export function authErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}

/** Shown when the browser (Brave Shields, an ad blocker) stopped a sign-in request. */
export const BLOCKED_SIGN_IN_MESSAGE =
  "Your browser's shields or an ad blocker blocked the sign-in. Allow this site and try again.";

/** What fetch and Firebase say when a request never reached the server. */
const NETWORK_FAILURE =
  /failed to fetch|networkerror|load failed|network request failed|err_blocked_by_client|blocked/i;

function errorText(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return '';
}

/**
 * True when a request failed before reaching the server: Firebase's
 * network-request-failed, an internal error caused by a failed fetch, or a raw fetch
 * TypeError ("Failed to fetch", Safari's "Load failed"). While the browser is online
 * that almost always means a blocker (Brave Shields, an ad or tracker blocker) stopped it.
 */
export function isBlockedRequest(error: unknown): boolean {
  const code = authErrorCode(error);
  if (code === 'auth/network-request-failed') return true;
  if (code !== '' && code !== 'auth/internal-error') return false;
  return NETWORK_FAILURE.test(errorText(error));
}

/** Logs the real code and message, so an unexpected auth error is never just "Something went wrong". */
export function logAuthError(error: unknown): void {
  console.error(
    `[auth] ${authErrorCode(error) || 'no code'}: ${errorText(error) || 'no message'}`,
    error,
  );
}

function browserOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/**
 * Turns a Firebase Auth error into a message for the user, or null when nothing should
 * be shown (the user closed the Google popup themselves).
 */
export function authErrorMessage(error: unknown, online = browserOnline()): string | null {
  if (isBlockedRequest(error)) {
    logAuthError(error);
    return online
      ? BLOCKED_SIGN_IN_MESSAGE
      : 'You are offline. Check your connection and try again.';
  }
  switch (authErrorCode(error)) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null;
    // Newer projects report every wrong email/password combination as invalid-credential.
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return 'Wrong email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead.';
    case 'auth/weak-password':
      return 'Choose a stronger password.';
    // New accounts: the login page replaces this with what exactly is missing. On sign-in it
    // only happens if "force upgrade on sign-in" is turned on in the console.
    case 'auth/password-does-not-meet-requirements':
      return "Your password no longer meets the requirements. Use 'Forgot password?' to choose a new one.";
    case 'auth/user-mismatch':
      return 'That is a different account. Sign in with the account you want to delete.';
    case 'auth/missing-password':
      return 'Enter your password.';
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/popup-blocked':
      return 'The browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/user-token-expired':
      return 'Your session has expired. Sign out and sign in again.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign in again first.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled.';
    default:
      logAuthError(error);
      return 'Something went wrong. Please try again.';
  }
}
