import { Auth, connectAuthEmulator } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { AUTH_EMULATOR_PORT, EMULATOR_HOST, FIRESTORE_EMULATOR_PORT } from './emulator-hosts';

/** `npm run start:emulator`: Auth and Firestore talk to the local emulators (firebase.json). */
export function connectAuthToEmulator(auth: Auth): void {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${AUTH_EMULATOR_PORT}`, {
    disableWarnings: true,
  });
}

export async function connectFirestoreToEmulator(db: Firestore): Promise<void> {
  const { connectFirestoreEmulator } = await import('firebase/firestore');
  connectFirestoreEmulator(db, EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
}
