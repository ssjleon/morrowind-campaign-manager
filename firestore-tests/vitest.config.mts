// Firestore rules tests (npm run test:rules). They run in Node against the Firestore
// emulator started by `firebase emulators:exec`, never against the real project.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Keep Vite's cache out of firestore-tests/.
  cacheDir: '../node_modules/.vite-rules-tests',
  test: {
    root: import.meta.dirname,
    include: ['**/*.test.ts'],
    environment: 'node',
    globals: true,
    // One emulator, one database: the files clear it between tests, so never in parallel.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
