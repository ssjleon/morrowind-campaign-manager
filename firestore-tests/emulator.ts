/**
 * The Firestore emulator for the rules tests, and the app's `firestore()` pointed at it.
 *
 * Each test file mocks `src/app/core/firebase.ts` with `emulatorFirebase` (see the files),
 * so the app's real CharacterBackend writes exactly what it writes in the browser, only to
 * the emulator, signed in as the user given to `signInAs`. The project id starts with
 * `demo-`: the emulator never reaches a real project with it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, FirebaseApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, Firestore, getFirestore } from 'firebase/firestore';

/** One project per test worker: the emulator keeps their data and rules apart. */
export const PROJECT_ID = `demo-morrowind-${process.env['VITEST_POOL_ID'] ?? '1'}`;

function emulatorHost(): { host: string; port: number } {
  const value = process.env['FIRESTORE_EMULATOR_HOST'];
  if (!value) {
    throw new Error('No Firestore emulator: run the rules tests with `npm run test:rules`.');
  }
  const [host, port] = value.split(':');
  return { host, port: Number(port) };
}

let env: RulesTestEnvironment | null = null;

/** The test environment with the project's firestore.rules loaded (once per file). */
export async function rulesEnv(): Promise<RulesTestEnvironment> {
  env ??= await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      ...emulatorHost(),
      rules: readFileSync(resolve(import.meta.dirname, '../firestore.rules'), 'utf8'),
    },
  });
  return env;
}

const apps: FirebaseApp[] = [];
let current: Firestore | null = null;

/**
 * From now on the app's firestore() is the emulator, signed in as `uid`. A verified email
 * by default, like a Google account or a verified email/password account.
 */
export function signInAs(uid: string, emailVerified = true): Firestore {
  const app = initializeApp({ projectId: PROJECT_ID }, `user-${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  const { host, port } = emulatorHost();
  connectFirestoreEmulator(db, host, port, {
    mockUserToken: {
      user_id: uid,
      sub: uid,
      email: `${uid}@example.com`,
      email_verified: emailVerified,
    },
  });
  current = db;
  return db;
}

/** What `src/app/core/firebase.ts` exports, for vi.mock. */
export const emulatorFirebase = {
  firestore: async (): Promise<Firestore> => {
    if (!current) throw new Error('Call signInAs() first');
    return current;
  },
  firebaseApp: () => {
    throw new Error('Not used in the rules tests');
  },
  firebaseAuth: () => {
    throw new Error('Not used in the rules tests');
  },
};

/** How many documents are at `path` (a collection) or whether it exists (a document), rules off. */
export async function countAsAdmin(path: string): Promise<number> {
  let count = 0;
  await (
    await rulesEnv()
  ).withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const parts = path.split('/').length;
    count =
      parts % 2 === 0
        ? (await db.doc(path).get()).exists
          ? 1
          : 0
        : (await db.collection(path).get()).size;
  });
  return count;
}

/** Clears the database between tests. */
export async function resetDatabase(): Promise<void> {
  await (await rulesEnv()).clearFirestore();
}

/** Closes every connection at the end of a file. */
export async function closeAll(): Promise<void> {
  await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
  current = null;
  await env?.cleanup();
  env = null;
}
