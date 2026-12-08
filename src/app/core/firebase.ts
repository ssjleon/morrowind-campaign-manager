/**
 * The one place that starts Firebase. Everything else asks for the instances here.
 *
 * Each instance is created the first time it is asked for (not when this file is
 * imported), so unit tests that replace AuthBackend never start the real SDK.
 *
 * Firestore is loaded with a dynamic import(): its code (about 400 kB) goes in a
 * separate file that the browser downloads only the first time Firestore is used,
 * instead of with the first page load. That's why firestore() returns a Promise.
 */
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { environment } from '../../environments/environment';
import { connectAuthToEmulator, connectFirestoreToEmulator } from './emulators';

export function firebaseApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(environment.firebaseConfig);
}

let authInstance: Auth | null = null;
let firestoreInstance: Promise<Firestore> | null = null;

export function firebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(firebaseApp());
    connectAuthToEmulator(authInstance);
  }
  return authInstance;
}

/** One Firestore instance, created (and connected to the emulator, if any) on first use. */
export function firestore(): Promise<Firestore> {
  firestoreInstance ??= import('firebase/firestore').then(async ({ getFirestore }) => {
    const db = getFirestore(firebaseApp());
    await connectFirestoreToEmulator(db);
    return db;
  });
  return firestoreInstance;
}
