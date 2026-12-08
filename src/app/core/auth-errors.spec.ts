import { authErrorMessage } from './auth-errors';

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

  it('has a general message for unknown errors', () => {
    expect(authErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
    expect(authErrorMessage(undefined)).toBe('Something went wrong. Please try again.');
  });
});
