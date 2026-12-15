/**
 * Route guards for signed-in pages and for the sign-in page.
 *
 * A guard is a function the router runs before opening a route. It returns `true` to
 * allow it, or a UrlTree to send the user somewhere else instead.
 * DM-only campaign pages use dmGuard (dm.guard.ts), which compares campaign.dmId with the uid.
 */
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

const DEFAULT_AFTER_SIGN_IN = '/dashboard';

/**
 * Returns `url` if it is a path inside this app, otherwise the dashboard.
 * Stops `?returnUrl=https://evil.example` (or `//evil.example`) sending users to another site.
 */
export function safeReturnUrl(url: string | null | undefined): string {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) {
    return DEFAULT_AFTER_SIGN_IN;
  }
  return url;
}

/** Only signed-in users; others go to /login?returnUrl=<the page they asked for>. */
export const authGuard: CanActivateFn = async (_route, state) => {
  // inject() only works before the first await, so get everything up front.
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ready();
  return user ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/**
 * Only users with a verified email (Google accounts always are); unverified users go to
 * /verify-email?returnUrl=..., signed-out users to /login. Used on the pages that create
 * or join characters and campaigns, whose Firestore rules also require a verified email.
 */
export const verifiedGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ready();
  if (user?.emailVerified) return true;
  const page = user ? '/verify-email' : '/login';
  return router.createUrlTree([page], { queryParams: { returnUrl: state.url } });
};

/** For /login: a user who is already signed in goes on to the return URL instead. */
export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ready();
  return user ? router.parseUrl(safeReturnUrl(route.queryParamMap.get('returnUrl'))) : true;
};
