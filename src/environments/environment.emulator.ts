import { environment as development } from './environment.development';

/**
 * `npm run start:emulator`: the development build against the local Firebase emulators
 * (Auth on 9099, Firestore on 8080), where the dev-only "Add test item" picker can write.
 */
export const environment = {
  ...development,
  useEmulators: true,
};
