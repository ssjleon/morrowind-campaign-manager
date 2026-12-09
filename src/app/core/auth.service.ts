import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AppUser } from '../models';
import { AuthBackend } from './auth-backend';
import { authErrorCode } from './auth-errors';
import { logWriteError, withTimeout } from './firestore-errors';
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

  /** Set while signUp runs, so the new account's auth event doesn't write the profile first. */
  private signingUp = false;
  /** Users whose profile was checked (or created) in this session. */
  private readonly profileChecked = new Set<string>();

  constructor() {
    const unsubscribe = this.backend.onUserChanged((user) => {
      this.currentUser.set(user);
      this.resolveReady(user);
      // Every sign-in (email, Google, or a session restored on page load) makes sure
      // users/{uid} exists, so accounts that missed it at sign-up get one now.
      if (user && !this.signingUp) void this.ensureProfile(user);
    });
    inject(DestroyRef).onDestroy(unsubscribe);
  }

  /**
   * Creates users/{uid} if it is missing, once per session and user. Never throws: a
   * missing profile breaks nothing in the app, so the error is only logged.
   */
  ensureProfile(user: AppUser, name = user.displayName): Promise<void> {
    if (this.profileChecked.has(user.uid)) return Promise.resolve();
    this.profileChecked.add(user.uid);
    // Google names can be longer than firestore.rules allows, so trim to 60 characters.
    const displayName = cleanDisplayName(name, user.email?.split('@')[0]);
    return withTimeout(this.backend.ensureProfile(user.uid, displayName)).then(
      () => undefined,
      (error: unknown) => {
        this.profileChecked.delete(user.uid); // try again at the next sign-in
        logWriteError('Creating the user profile (users/{uid})', error);
      },
    );
  }

  /** Resolves with the current user once Firebase knows whether someone is signed in. */
  ready(): Promise<AppUser | null> {
    const user = this.currentUser();
    return user === undefined ? this.firstState : Promise.resolve(user);
  }

  // The sign-in methods also set the signal themselves, so authGuard sees the user even if
  // the next onAuthStateChanged event hasn't arrived yet when the login page navigates on.

  async signIn(email: string, password: string): Promise<void> {
    const user = await this.backend.signIn(email.trim(), password);
    this.currentUser.set(user);
    await this.ensureProfile(user);
  }

  /**
   * Creates the account, sets its display name, writes users/{uid} and sends the
   * verification email.
   */
  async signUp(displayName: string, email: string, password: string): Promise<void> {
    const name = cleanDisplayName(displayName);
    this.signingUp = true;
    let user: AppUser;
    try {
      user = await this.backend.createAccount(email.trim(), password);
      await this.backend.setDisplayName(name);
    } finally {
      this.signingUp = false;
    }
    // Changing the profile doesn't fire onAuthStateChanged, so update the signal here
    // to show the name in the header straight away.
    this.currentUser.set({ ...user, displayName: name });
    // The account exists now: a failed profile write is logged, not thrown, and the
    // next sign-in creates it.
    await this.ensureProfile(user, name);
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

  /** Signs in with a Google popup and makes sure users/{uid} exists. */
  async signInWithGoogle(): Promise<void> {
    const user = await this.backend.signInWithGoogle();
    this.currentUser.set(user);
    await this.ensureProfile(user);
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
    this.profileChecked.clear();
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
