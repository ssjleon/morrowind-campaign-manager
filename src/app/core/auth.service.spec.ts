import { TestBed } from '@angular/core/testing';
import { AppUser } from '../models';
import { AuthBackend } from './auth-backend';
import { AuthService, cleanDisplayName } from './auth.service';

const alice: AppUser = { uid: 'alice-uid', displayName: 'Alice', email: 'alice@example.com' };

/** Stands in for the Firebase SDK. `emit` plays the part of onAuthStateChanged. */
class FakeAuthBackend {
  private listener?: (user: AppUser | null) => void;
  readonly unsubscribe = vi.fn();
  readonly onUserChanged = vi.fn((callback: (user: AppUser | null) => void) => {
    this.listener = callback;
    return this.unsubscribe;
  });
  readonly signIn = vi.fn(async (): Promise<AppUser> => alice);
  readonly createAccount = vi.fn(async (): Promise<AppUser> => ({ ...alice, displayName: null }));
  readonly setDisplayName = vi.fn(async () => {});
  readonly signInWithGoogle = vi.fn(async () => ({ user: alice, isNewUser: true }));
  readonly saveProfile = vi.fn(async () => {});
  readonly signOut = vi.fn(async () => {});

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
      expect(backend.saveProfile).toHaveBeenCalledWith('alice-uid', 'Alice');
    });

    it('shows the display name straight away, though updateProfile fires no auth event', async () => {
      backend.emit(null);
      await service.signUp('Alice', 'alice@example.com', 'secret1');
      expect(service.user()?.displayName).toBe('Alice');
    });

    it('cuts the display name to 60 characters', async () => {
      await service.signUp('x'.repeat(80), 'alice@example.com', 'secret1');
      expect(backend.saveProfile).toHaveBeenCalledWith('alice-uid', 'x'.repeat(60));
    });

    it('writes no profile when the email is already in use', async () => {
      const error = { code: 'auth/email-already-in-use' };
      backend.createAccount.mockRejectedValueOnce(error);
      await expect(service.signUp('Alice', 'alice@example.com', 'secret1')).rejects.toBe(error);
      expect(backend.saveProfile).not.toHaveBeenCalled();
    });
  });

  describe('signInWithGoogle', () => {
    it('writes users/{uid} for a new user, with the name cut to 60 characters', async () => {
      const longName = 'Sotha Sil, Lord of the Clockwork City, Father of Mysteries, Tribunal';
      backend.signInWithGoogle.mockResolvedValueOnce({
        user: { ...alice, displayName: longName },
        isNewUser: true,
      });
      await service.signInWithGoogle();
      expect(backend.saveProfile).toHaveBeenCalledWith('alice-uid', longName.slice(0, 60).trim());
      expect(service.user()?.uid).toBe('alice-uid');
    });

    it('does not write the profile again for a returning user', async () => {
      backend.signInWithGoogle.mockResolvedValueOnce({ user: alice, isNewUser: false });
      await service.signInWithGoogle();
      expect(backend.saveProfile).not.toHaveBeenCalled();
    });

    it('uses the start of the email when the Google account has no name', async () => {
      backend.signInWithGoogle.mockResolvedValueOnce({
        user: { ...alice, displayName: null },
        isNewUser: true,
      });
      await service.signInWithGoogle();
      expect(backend.saveProfile).toHaveBeenCalledWith('alice-uid', 'alice');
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
