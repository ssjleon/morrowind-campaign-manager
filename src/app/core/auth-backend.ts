/**
 * Thin wrapper around the Firebase JS SDK calls that AuthService needs.
 *
 * Why a class instead of calling the SDK in AuthService directly: Angular's test runner
 * can't replace ES module imports (no vi.mock), but it can replace an injectable class.
 * Tests provide a fake AuthBackend, so all the decisions in AuthService are tested
 * without a network or a real Firebase project. Keep this file free of logic.
 */
import { Injectable } from '@angular/core';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
  validatePassword,
} from 'firebase/auth';
import { AppUser } from '../models';
import { firebaseAuth, firestore } from './firebase';
import { FirebaseStrengthOptions } from './password-policy';

function toAppUser(user: User): AppUser {
  // Firebase already marks Google sign-ins as verified; checking the provider as well
  // makes sure a Google account never sees the "verify your email" banner.
  const viaGoogle = user.providerData.some((p) => p.providerId === 'google.com');
  return {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified || viaGoogle,
  };
}

function signedInUser(): User {
  const user = firebaseAuth().currentUser;
  if (!user) throw new Error('No signed-in user');
  return user;
}

@Injectable({ providedIn: 'root' })
export class AuthBackend {
  /** Calls `callback` now and on every sign-in or sign-out. Returns an unsubscribe function. */
  onUserChanged(callback: (user: AppUser | null) => void): () => void {
    return onAuthStateChanged(firebaseAuth(), (user) => callback(user ? toAppUser(user) : null));
  }

  async signIn(email: string, password: string): Promise<AppUser> {
    const credential = await signInWithEmailAndPassword(firebaseAuth(), email, password);
    return toAppUser(credential.user);
  }

  async createAccount(email: string, password: string): Promise<AppUser> {
    const credential = await createUserWithEmailAndPassword(firebaseAuth(), email, password);
    return toAppUser(credential.user);
  }

  /** Sets the display name on the currently signed-in Firebase Auth user. */
  async setDisplayName(displayName: string): Promise<void> {
    await updateProfile(signedInUser(), { displayName });
  }

  /** Emails the signed-in user a link that verifies their address. */
  async sendVerificationEmail(): Promise<void> {
    await sendEmailVerification(signedInUser());
  }

  /**
   * Fetches the signed-in user again from Firebase (e.g. after they clicked the
   * verification link in another tab). Also refreshes the ID token, because Firestore
   * rules read email_verified from the token, not from the user record.
   */
  async reloadUser(): Promise<AppUser | null> {
    const user = firebaseAuth().currentUser;
    if (!user) return null;
    await reload(user);
    await user.getIdToken(true);
    return toAppUser(user);
  }

  async sendPasswordReset(email: string): Promise<void> {
    await sendPasswordResetEmail(firebaseAuth(), email);
  }

  async signInWithGoogle(): Promise<AppUser> {
    const credential = await signInWithPopup(firebaseAuth(), new GoogleAuthProvider());
    return toAppUser(credential.user);
  }

  /**
   * Creates users/{uid} = { displayName, createdAt } when it doesn't exist yet, and leaves
   * an existing profile alone (writing it again would be an update, which may not change
   * createdAt). Returns whether it was created.
   */
  async ensureProfile(uid: string, displayName: string): Promise<boolean> {
    // Loaded on demand, like in firebase.ts, to keep Firestore out of the first download.
    const { doc, getDoc, serverTimestamp, setDoc } = await import('firebase/firestore');
    const db = await firestore();
    const ref = doc(db, 'users', uid);
    if ((await getDoc(ref)).exists()) return false;
    await setDoc(ref, { displayName, createdAt: serverTimestamp() });
    return true;
  }

  async signOut(): Promise<void> {
    await signOut(firebaseAuth());
  }

  /**
   * The password policy set in the Firebase console. validatePassword checks a password
   * against it (fetching it once and caching it); with '' we only want the policy itself.
   */
  async passwordPolicy(): Promise<FirebaseStrengthOptions> {
    const status = await validatePassword(firebaseAuth(), '');
    return status.passwordPolicy.customStrengthOptions;
  }

  // ---- Deleting the account ----

  /** The sign-in methods of the signed-in user, e.g. ['password'] or ['google.com']. */
  providerIds(): string[] {
    return signedInUser().providerData.map((p) => p.providerId);
  }

  /** When the user last signed in (or re-authenticated), from their ID token. */
  async authTime(): Promise<Date> {
    const token = await signedInUser().getIdTokenResult();
    return new Date(token.authTime);
  }

  /** Confirms the password again, which counts as a fresh sign-in for deleteUser. */
  async reauthenticateWithPassword(password: string): Promise<void> {
    const user = signedInUser();
    if (!user.email) throw new Error('This account has no email address');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  }

  async reauthenticateWithGoogle(): Promise<void> {
    await reauthenticateWithPopup(signedInUser(), new GoogleAuthProvider());
  }

  /** Deletes users/{uid}. Succeeds when it doesn't exist. */
  async deleteProfile(uid: string): Promise<void> {
    const { deleteDoc, doc } = await import('firebase/firestore');
    const db = await firestore();
    await deleteDoc(doc(db, 'users', uid));
  }

  /** Deletes the Firebase Auth user, which also signs them out. */
  async deleteCurrentUser(): Promise<void> {
    await deleteUser(signedInUser());
  }
}
