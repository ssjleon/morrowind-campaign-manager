import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AppUser } from '../models';
import { AuthBackend } from './auth-backend';

/** Longest display name allowed (same limit as firestore.rules). */
export const DISPLAY_NAME_MAX = 60;

/** Trims a display name and cuts it to DISPLAY_NAME_MAX characters. */
export function cleanDisplayName(name: string | null | undefined, fallback = 'Outlander'): string {
  const trimmed = (name ?? '').trim().slice(0, DISPLAY_NAME_MAX).trim();
  return trimmed || fallback;
}

/**
 * The current user, as a signal, plus sign-in, sign-up and sign-out.
 *
 * `user()` is:
 * - `undefined` while Firebase is still restoring a saved session (right after page load),
 * - `null` when nobody is signed in,
 * - the AppUser otherwise.
 * Templates can check `user() === undefined` to avoid flashing the signed-out view.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly backend = inject(AuthBackend);

  private readonly currentUser = signal<AppUser | null | undefined>(undefined);
  readonly user = this.currentUser.asReadonly();
  readonly isSignedIn = computed(() => !!this.currentUser());

  private resolveReady!: (user: AppUser | null) => void;
  private readonly firstState = new Promise<AppUser | null>((resolve) => {
    this.resolveReady = resolve;
  });

  constructor() {
    const unsubscribe = this.backend.onUserChanged((user) => {
      this.currentUser.set(user);
      this.resolveReady(user);
    });
    inject(DestroyRef).onDestroy(unsubscribe);
  }

  /** Resolves with the current user once Firebase knows whether someone is signed in. */
  ready(): Promise<AppUser | null> {
    const user = this.currentUser();
    return user === undefined ? this.firstState : Promise.resolve(user);
  }

  // The sign-in methods also set the signal themselves, so authGuard sees the user even if
  // the next onAuthStateChanged event hasn't arrived yet when the login page navigates on.

  async signIn(email: string, password: string): Promise<void> {
    this.currentUser.set(await this.backend.signIn(email.trim(), password));
  }

  /** Creates the account, sets its display name and writes users/{uid}. */
  async signUp(displayName: string, email: string, password: string): Promise<void> {
    const name = cleanDisplayName(displayName);
    const user = await this.backend.createAccount(email.trim(), password);
    await this.backend.setDisplayName(name);
    // Changing the profile doesn't fire onAuthStateChanged, so update the signal here
    // to show the name in the header straight away.
    this.currentUser.set({ ...user, displayName: name });
    await this.backend.saveProfile(user.uid, name);
  }

  /** Signs in with a Google popup; the first time, also writes users/{uid}. */
  async signInWithGoogle(): Promise<void> {
    const { user, isNewUser } = await this.backend.signInWithGoogle();
    this.currentUser.set(user);
    if (isNewUser) {
      // Google names can be longer than firestore.rules allows, so trim to 60 characters.
      const fallback = user.email?.split('@')[0];
      await this.backend.saveProfile(user.uid, cleanDisplayName(user.displayName, fallback));
    }
  }

  async signOut(): Promise<void> {
    await this.backend.signOut();
    this.currentUser.set(null);
  }
}
