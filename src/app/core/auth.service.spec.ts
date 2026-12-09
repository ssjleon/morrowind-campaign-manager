import { TestBed } from '@angular/core/testing';
import { AppUser } from '../models';
import { AuthBackend } from './auth-backend';
import { AuthService, cleanDisplayName, VERIFICATION_COOLDOWN_MS } from './auth.service';
import { FALLBACK_POLICY } from './password-policy';

const alice: AppUser = {
  uid: 'alice-uid',
  displayName: 'Alice',
  email: 'alice@example.com',
  emailVerified: true,
};
const unverifiedAlice: AppUser = { ...alice, emailVerified: false };

/** Stands in for the Firebase SDK. `emit` plays the part of onAuthStateChanged. */
class FakeAuthBackend {
  private listener?: (user: AppUser | null) => void;
  readonly unsubscribe = vi.fn();
  readonly onUserChanged = vi.fn((callback: (user: AppUser | null) => void) => {
    this.listener = callback;
    return this.unsubscribe;
  });
  readonly signIn = vi.fn(async (): Promise<AppUser> => alice);
  readonly createAccount = vi.fn(async (): Promise<AppUser> => ({
    ...unverifiedAlice,
    displayName: null,
  }));
  readonly sendVerificationEmail = vi.fn(async () => {});
  readonly reloadUser = vi.fn(async (): Promise<AppUser | null> => alice);
  readonly sendPasswordReset = vi.fn(async () => {});
  readonly setDisplayName = vi.fn(async () => {});
  readonly signInWithGoogle = vi.fn(async (): Promise<AppUser> => alice);
  readonly ensureProfile = vi.fn(async () => true);
  readonly signOut = vi.fn(async () => {});
  readonly passwordPolicy = vi.fn(async () => ({
    minPasswordLength: 10,
    containsUppercaseLetter: true,
  }));

  emit(user: AppUser | null): void {
    this.listener!(user);
  }
}

describe('AuthService', () => {
  let backend: FakeAuthBackend;
  let service: AuthService;

  beforeEach(() => {
    backend = new FakeAuthBackend();
    TestBed.configureTestingModule({
      // Dependency injection lets the test hand AuthService a fake instead of the real SDK.
      providers: [{ provide: AuthBackend, useValue: backend }],
    });
    service = TestBed.inject(AuthService);
  });

  describe('passwordPolicy', () => {
    it('uses the policy from the Firebase console', async () => {
      expect(await service.passwordPolicy()).toEqual(
        expect.objectContaining({ minLength: 10, upper: true, lower: false }),
      );
    });

    it('falls back to 8 characters, upper, lower and a number when it cannot be read', async () => {
      backend.passwordPolicy.mockRejectedValueOnce(new Error('offline'));
      expect(await service.passwordPolicy()).toEqual(FALLBACK_POLICY);
    });
  });

  it('clearUser forgets the user without calling Firebase', () => {
    backend.emit(alice);
    service.clearUser();
    expect(service.user()).toBeNull();
    expect(backend.signOut).not.toHaveBeenCalled();
  });

  describe('user signal', () => {
    it('is undefined until Firebase reports the first auth state', () => {
      expect(service.user()).toBeUndefined();
      expect(service.isSignedIn()).toBe(false);
    });

    it('follows sign-in and sign-out events', () => {
      backend.emit(alice);
      expect(service.user()).toEqual(alice);
      expect(service.isSignedIn()).toBe(true);

      backend.emit(null);
      expect(service.user()).toBeNull();
      expect(service.isSignedIn()).toBe(false);
    });

    it('stops listening when the app is destroyed', () => {
      TestBed.resetTestingModule();
      expect(backend.unsubscribe).toHaveBeenCalled();
    });
  });

  describe('ready()', () => {
    it('waits for the first auth state', async () => {
      let settled = false;
      const ready = service.ready().then((user) => {
        settled = true;
        return user;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      backend.emit(alice);
      await expect(ready).resolves.toEqual(alice);
    });

    it('resolves with the current user once the state is known', async () => {
      backend.emit(alice);
      backend.emit(null);
      await expect(service.ready()).resolves.toBeNull();
    });
  });

  describe('signIn', () => {
    it('trims the email and sets the user without waiting for an auth event', async () => {
      await service.signIn('  alice@example.com ', 'secret1');
      expect(backend.signIn).toHaveBeenCalledWith('alice@example.com', 'secret1');
      expect(service.user()).toEqual(alice);
    });

    it('passes Firebase errors to the caller', async () => {
      const error = { code: 'auth/invalid-credential' };
      backend.signIn.mockRejectedValueOnce(error);
      await expect(service.signIn('alice@example.com', 'wrong')).rejects.toBe(error);
      expect(service.user()).toBeUndefined();
    });
  });

  describe('signUp', () => {
    it('creates the account, sets the display name and writes users/{uid}', async () => {
      await service.signUp('  Alice ', 'alice@example.com', 'secret1');
      expect(backend.createAccount).toHaveBeenCalledWith('alice@example.com', 'secret1');
      expect(backend.setDisplayName).toHaveBeenCalledWith('Alice');
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', 'Alice');
    });

    it("doesn't let the new account's auth event write the profile without its name", async () => {
      backend.createAccount.mockImplementationOnce(async () => {
        backend.emit({ ...unverifiedAlice, displayName: null });
        return { ...unverifiedAlice, displayName: null };
      });
      await service.signUp('Alice', 'alice@example.com', 'secret1');
      expect(backend.ensureProfile).toHaveBeenCalledOnce();
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', 'Alice');
    });

    it('still succeeds, and logs the error, when the profile write fails', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.ensureProfile.mockRejectedValueOnce({ code: 'permission-denied', message: 'no' });
      await expect(
        service.signUp('Alice', 'alice@example.com', 'secret1'),
      ).resolves.toBeUndefined();
      expect(spy.mock.calls[0][0]).toContain('permission-denied');
      spy.mockRestore();
    });

    it('shows the display name straight away, though updateProfile fires no auth event', async () => {
      backend.emit(null);
      await service.signUp('Alice', 'alice@example.com', 'secret1');
      expect(service.user()?.displayName).toBe('Alice');
    });

    it('cuts the display name to 60 characters', async () => {
      await service.signUp('x'.repeat(80), 'alice@example.com', 'secret1');
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', 'x'.repeat(60));
    });

    it('writes no profile when the email is already in use', async () => {
      const error = { code: 'auth/email-already-in-use' };
      backend.createAccount.mockRejectedValueOnce(error);
      await expect(service.signUp('Alice', 'alice@example.com', 'secret1')).rejects.toBe(error);
      expect(backend.ensureProfile).not.toHaveBeenCalled();
      expect(backend.sendVerificationEmail).not.toHaveBeenCalled();
    });

    it('sends the verification email and leaves the user unverified', async () => {
      await service.signUp('Alice', 'alice@example.com', 'secret1');
      expect(backend.sendVerificationEmail).toHaveBeenCalledOnce();
      expect(service.needsVerification()).toBe(true);
    });

    it('still succeeds when the verification email fails to send', async () => {
      backend.sendVerificationEmail.mockRejectedValueOnce({ code: 'auth/network-request-failed' });
      await expect(
        service.signUp('Alice', 'alice@example.com', 'secret1'),
      ).resolves.toBeUndefined();
      expect(service.resendAvailableAt()).toBe(0); // so Resend works straight away
    });
  });

  describe('needsVerification', () => {
    it('is true only for a signed-in user with an unverified email', () => {
      expect(service.needsVerification()).toBe(false); // still loading
      backend.emit(null);
      expect(service.needsVerification()).toBe(false);
      backend.emit(unverifiedAlice);
      expect(service.needsVerification()).toBe(true);
      backend.emit(alice);
      expect(service.needsVerification()).toBe(false);
    });
  });

  describe('sendVerificationEmail', () => {
    // Fake timers let the test set the clock instead of waiting a real minute.
    beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
    afterEach(() => vi.useRealTimers());

    it('sends the email and starts a one-minute cooldown', async () => {
      expect(await service.sendVerificationEmail()).toBe(true);
      expect(backend.sendVerificationEmail).toHaveBeenCalledOnce();
      expect(service.resendAvailableAt()).toBe(1_000_000 + VERIFICATION_COOLDOWN_MS);
    });

    it('refuses to send again during the cooldown', async () => {
      await service.sendVerificationEmail();
      vi.setSystemTime(1_000_000 + VERIFICATION_COOLDOWN_MS - 1);
      expect(await service.sendVerificationEmail()).toBe(false);
      expect(backend.sendVerificationEmail).toHaveBeenCalledOnce();
    });

    it('sends again once the cooldown is over', async () => {
      await service.sendVerificationEmail();
      vi.setSystemTime(1_000_000 + VERIFICATION_COOLDOWN_MS);
      expect(await service.sendVerificationEmail()).toBe(true);
      expect(backend.sendVerificationEmail).toHaveBeenCalledTimes(2);
    });

    it('starts no cooldown when sending fails', async () => {
      const error = { code: 'auth/too-many-requests' };
      backend.sendVerificationEmail.mockRejectedValueOnce(error);
      await expect(service.sendVerificationEmail()).rejects.toBe(error);
      expect(service.resendAvailableAt()).toBe(0);
    });

    it('resets the cooldown on sign-out', async () => {
      await service.sendVerificationEmail();
      await service.signOut();
      expect(service.resendAvailableAt()).toBe(0);
    });
  });

  describe('refreshUser', () => {
    it('updates the signal with the reloaded user, e.g. once verified', async () => {
      backend.emit(unverifiedAlice);
      expect(await service.refreshUser()).toEqual(alice);
      expect(service.user()?.emailVerified).toBe(true);
      expect(service.needsVerification()).toBe(false);
    });

    it('leaves the signal alone when nobody is signed in', async () => {
      backend.emit(null);
      backend.reloadUser.mockResolvedValueOnce(null);
      expect(await service.refreshUser()).toBeNull();
      expect(service.user()).toBeNull();
    });
  });

  describe('sendPasswordReset', () => {
    it('sends the reset email to the trimmed address', async () => {
      await service.sendPasswordReset(' alice@example.com ');
      expect(backend.sendPasswordReset).toHaveBeenCalledWith('alice@example.com');
    });

    it('succeeds the same way when no account has the email', async () => {
      backend.sendPasswordReset.mockRejectedValueOnce({ code: 'auth/user-not-found' });
      await expect(service.sendPasswordReset('nobody@example.com')).resolves.toBeUndefined();
    });

    it('passes other errors on', async () => {
      const error = { code: 'auth/network-request-failed' };
      backend.sendPasswordReset.mockRejectedValueOnce(error);
      await expect(service.sendPasswordReset('alice@example.com')).rejects.toBe(error);
    });
  });

  describe('signInWithGoogle', () => {
    it('makes sure users/{uid} exists, with the name cut to 60 characters', async () => {
      const longName = 'Sotha Sil, Lord of the Clockwork City, Father of Mysteries, Tribunal';
      backend.signInWithGoogle.mockResolvedValueOnce({ ...alice, displayName: longName });
      await service.signInWithGoogle();
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', longName.slice(0, 60).trim());
      expect(service.user()?.uid).toBe('alice-uid');
    });

    it('uses the start of the email when the Google account has no name', async () => {
      backend.signInWithGoogle.mockResolvedValueOnce({ ...alice, displayName: null });
      await service.signInWithGoogle();
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', 'alice');
    });
  });

  describe('profile on sign-in', () => {
    it('checks the profile on email sign-in', async () => {
      await service.signIn('alice@example.com', 'secret1');
      expect(backend.ensureProfile).toHaveBeenCalledWith('alice-uid', 'Alice');
    });

    it('checks it when a saved session is restored, once per session', () => {
      backend.emit(alice);
      backend.emit(alice);
      expect(backend.ensureProfile).toHaveBeenCalledOnce();
    });

    it('tries again at the next sign-in after a failure', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.ensureProfile.mockRejectedValueOnce({ code: 'unavailable' });
      await service.signIn('alice@example.com', 'secret1');
      await service.signIn('alice@example.com', 'secret1');
      expect(backend.ensureProfile).toHaveBeenCalledTimes(2);
      spy.mockRestore();
    });
  });

  it('signOut clears the user', async () => {
    backend.emit(alice);
    await service.signOut();
    expect(backend.signOut).toHaveBeenCalled();
    expect(service.user()).toBeNull();
  });
});

describe('cleanDisplayName', () => {
  it('trims spaces and cuts to 60 characters', () => {
    expect(cleanDisplayName('  Nerevar  ')).toBe('Nerevar');
    expect(cleanDisplayName('a'.repeat(61))).toHaveLength(60);
  });

  it('uses the fallback for empty or missing names', () => {
    expect(cleanDisplayName('   ')).toBe('Outlander');
    expect(cleanDisplayName(null, 'alice')).toBe('alice');
  });
});
