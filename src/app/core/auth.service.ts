import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AppUser } from '../models';
import { AuthBackend } from './auth-backend';
import { authErrorCode } from './auth-errors';
import { FALLBACK_POLICY, PasswordPolicy, policyFromFirebase } from './password-policy';

/** Longest display name allowed (same limit as firestore.rules). */
export const DISPLAY_NAME_MAX = 60;

/** How long Resend stays disabled after a verification email is sent. */
export const VERIFICATION_COOLDOWN_MS = 60_000;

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
  /** Signed in with an email address that isn't verified yet. */
  readonly needsVerification = computed(() => {
    const user = this.currentUser();
    return !!user && !user.emailVerified;
  });

  private readonly verificationSentAt = signal<number | null>(null);
  /** Time (ms since 1970, like Date.now()) from which another verification email may be sent. */
  readonly resendAvailableAt = computed(() => {
    const sentAt = this.verificationSentAt();
    return sentAt === null ? 0 : sentAt + VERIFICATION_COOLDOWN_MS;
  });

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

  /**
   * Creates the account, sets its display name, writes users/{uid} and sends the
   * verification email.
   */
  async signUp(displayName: string, email: string, password: string): Promise<void> {
    const name = cleanDisplayName(displayName);
    const user = await this.backend.createAccount(email.trim(), password);
    await this.backend.setDisplayName(name);
    // Changing the profile doesn't fire onAuthStateChanged, so update the signal here
    // to show the name in the header straight away.
    this.currentUser.set({ ...user, displayName: name });
    await this.backend.saveProfile(user.uid, name);
    // The account exists now, so a failed email must not fail the sign-up: the banner's
    // Resend button can send it again.
    await this.sendVerificationEmail().catch(() => undefined);
  }

  /**
   * Sends the verification email to the signed-in user. Returns false, without sending,
   * while the cooldown after the last email is still running.
   */
  async sendVerificationEmail(): Promise<boolean> {
    if (Date.now() < this.resendAvailableAt()) return false;
    await this.backend.sendVerificationEmail();
    this.verificationSentAt.set(Date.now());
    return true;
  }

  /** Reloads the user from Firebase, e.g. to see whether they have verified their email. */
  async refreshUser(): Promise<AppUser | null> {
    const user = await this.backend.reloadUser();
    if (user) this.currentUser.set(user);
    return user;
  }

  /**
   * Sends a password reset link. Succeeds whether or not an account has this email, so
   * the page can't be used to find out which addresses have accounts.
   */
  async sendPasswordReset(email: string): Promise<void> {
    try {
      await this.backend.sendPasswordReset(email.trim());
    } catch (error) {
      if (authErrorCode(error) !== 'auth/user-not-found') throw error;
    }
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
    this.clearUser();
  }

  /**
   * Forgets the signed-in user, e.g. after the account was deleted (deleting the Firebase
   * user already signs it out, so there is nothing to call).
   */
  clearUser(): void {
    this.currentUser.set(null);
    this.verificationSentAt.set(null);
  }

  /**
   * The password requirements for new accounts, as set in the Firebase console, or
   * FALLBACK_POLICY when they can't be fetched (e.g. offline).
   */
  async passwordPolicy(): Promise<PasswordPolicy> {
    try {
      return policyFromFirebase(await this.backend.passwordPolicy());
    } catch {
      return FALLBACK_POLICY;
    }
  }
}
