import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

/**
 * Connecting to the local Firebase emulators. These are no-ops: only the `emulator` build
 * configuration (`npm run start:emulator`) swaps in emulators.emulator.ts, so the
 * emulator code never reaches the normal or production bundles.
 */
export function connectAuthToEmulator(_auth: Auth): void {}

export async function connectFirestoreToEmulator(_db: Firestore): Promise<void> {}
