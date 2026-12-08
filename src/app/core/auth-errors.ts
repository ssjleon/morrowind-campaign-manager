/** The `code` of a Firebase error (e.g. 'auth/wrong-password'), or '' for other errors. */
export function authErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}

/**
 * Turns a Firebase Auth error into a message for the user, or null when nothing should
 * be shown (the user closed the Google popup themselves).
 */
export function authErrorMessage(error: unknown): string | null {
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
    case 'auth/network-request-failed':
      return 'Could not reach the server. Check your connection and try again.';
    case 'auth/popup-blocked':
      return 'The browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/user-token-expired':
      return 'Your session has expired. Sign out and sign in again.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign in again first.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
