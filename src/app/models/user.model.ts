import type { Timestamp } from 'firebase/firestore';

/**
 * A user's profile document, users/{uid}. Written once at sign-up.
 *
 * There is no role field: a user is the DM of the campaigns where campaigns/{id}.dmId
 * is their uid, and a player through the characters where characters/{id}.ownerId is
 * their uid. The same user can be both.
 */
export interface UserProfile {
  /** 1 to 60 characters (checked by firestore.rules). */
  displayName: string;
  createdAt: Timestamp;
}

/** The signed-in user as the app sees it (a small copy of Firebase Auth's User). */
export interface AppUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  /**
   * True once the user has opened the link in the verification email. Always true for
   * Google accounts, whose addresses Google has already verified.
   */
  emailVerified: boolean;
}
