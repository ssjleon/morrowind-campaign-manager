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
    // Each worker has its own project (emulator.ts), so files can run side by side; the files
    // clear their project between tests.
    maxWorkers: 5,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
