import { authErrorMessage, BLOCKED_SIGN_IN_MESSAGE, isBlockedRequest } from './auth-errors';

const err = (code: string) => ({ code });

describe('authErrorMessage', () => {
  it('reports a wrong email or password', () => {
    expect(authErrorMessage(err('auth/invalid-credential'))).toBe('Wrong email or password.');
    expect(authErrorMessage(err('auth/wrong-password'))).toBe('Wrong email or password.');
    expect(authErrorMessage(err('auth/user-not-found'))).toBe('Wrong email or password.');
  });

  it('reports an email that is already in use', () => {
    expect(authErrorMessage(err('auth/email-already-in-use'))).toContain('already exists');
  });

  it('shows nothing when the user closes the Google popup', () => {
    expect(authErrorMessage(err('auth/popup-closed-by-user'))).toBeNull();
  });

  it('asks an old password to be reset if Firebase forces an upgrade on sign-in', () => {
    expect(authErrorMessage(err('auth/password-does-not-meet-requirements'))).toContain(
      'Forgot password?',
    );
  });

  it('asks the user to sign in again for sensitive actions', () => {
    expect(authErrorMessage(err('auth/requires-recent-login'))).toBe(
      'For your security, please sign in again first.',
    );
    expect(authErrorMessage(err('auth/user-mismatch'))).toContain('different account');
  });

  describe('with console.error silenced', () => {
    let spy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => (spy = vi.spyOn(console, 'error').mockImplementation(() => {})));
    afterEach(() => spy.mockRestore());

    it('has a general message for unknown errors and logs the real code', () => {
      expect(authErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
      expect(authErrorMessage(undefined)).toBe('Something went wrong. Please try again.');
      expect(authErrorMessage(err('auth/something-new'))).toBe(
        'Something went wrong. Please try again.',
      );
      expect(spy.mock.calls[2][0]).toBe('[auth] auth/something-new: no message');
    });

    it('says a blocker stopped the sign-in when a request was blocked while online', () => {
      expect(authErrorMessage(err('auth/network-request-failed'), true)).toBe(
        BLOCKED_SIGN_IN_MESSAGE,
      );
      expect(authErrorMessage(new TypeError('Failed to fetch'), true)).toBe(
        BLOCKED_SIGN_IN_MESSAGE,
      );
      const internal = { code: 'auth/internal-error', message: 'TypeError: Failed to fetch' };
      expect(authErrorMessage(internal, true)).toBe(BLOCKED_SIGN_IN_MESSAGE);
      expect(spy).toHaveBeenCalledTimes(3);
    });

    it('says offline instead when the browser is offline', () => {
      expect(authErrorMessage(err('auth/network-request-failed'), false)).toContain('offline');
    });
  });

  it('only treats network failures as blocked', () => {
    expect(isBlockedRequest(err('auth/wrong-password'))).toBe(false);
    expect(isBlockedRequest({ code: 'auth/internal-error', message: 'bad config' })).toBe(false);
    expect(isBlockedRequest(new Error('boom'))).toBe(false);
  });
});
