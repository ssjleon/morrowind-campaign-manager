import { CanDeactivateFn } from '@angular/router';

/** A page that may hold changes that leaving would lose. */
export interface CanLeave {
  /** True (or a promise of true) when it's fine to leave, e.g. after asking the player. */
  canLeave(): boolean | Promise<boolean>;
}

/**
 * `canDeactivate` guard: Angular runs it before navigating away from the route, and cancels
 * the navigation if it returns false. The page decides (and asks the player) in canLeave(),
 * so this file imports nothing heavy and can stay in the first download with the routes.
 */
export const unsavedChangesGuard: CanDeactivateFn<CanLeave> = (component) =>
  component?.canLeave ? component.canLeave() : true;
