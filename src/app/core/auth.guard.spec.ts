import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  convertToParamMap,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AppUser } from '../models';
import { authGuard, guestGuard, safeReturnUrl, verifiedGuard } from './auth.guard';
import { AuthService } from './auth.service';

const alice: AppUser = {
  uid: 'alice-uid',
  displayName: 'Alice',
  email: 'alice@example.com',
  emailVerified: true,
};
const unverifiedAlice: AppUser = { ...alice, emailVerified: false };

@Component({ template: 'page' })
class StubPage {}

describe('auth guards', () => {
  let ready: ReturnType<typeof vi.fn<() => Promise<AppUser | null>>>;

  function setUp(user: AppUser | null): void {
    ready = vi.fn(() => Promise.resolve(user));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { ready: () => ready() } },
        provideRouter([
          { path: 'login', component: StubPage, canActivate: [guestGuard] },
          { path: 'dashboard', component: StubPage, canActivate: [authGuard] },
          { path: 'verify-email', component: StubPage, canActivate: [authGuard] },
          {
            path: 'characters/new',
            component: StubPage,
            canActivate: [authGuard, verifiedGuard],
          },
        ]),
      ],
    });
  }

  // Guards use inject(), so they must run inside an injection context.
  function runAuthGuard(url: string) {
    return TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;
  }

  function runVerifiedGuard(url: string) {
    return TestBed.runInInjectionContext(() =>
      verifiedGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;
  }

  function runGuestGuard(returnUrl?: string) {
    const route = {
      queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}),
    } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() =>
      guestGuard(route, {} as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;
  }

  const serialize = (result: boolean | UrlTree) =>
    result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;

  describe('authGuard', () => {
    it('lets a signed-in user in', async () => {
      setUp(alice);
      expect(await runAuthGuard('/dashboard')).toBe(true);
    });

    it('sends a signed-out user to sign-in with a return URL', async () => {
      setUp(null);
      const result = await runAuthGuard('/characters/new');
      expect(result).toBeInstanceOf(UrlTree);
      const tree = result as UrlTree;
      expect(tree.root.children['primary'].segments.map((s) => s.path)).toEqual(['login']);
      expect(tree.queryParams).toEqual({ returnUrl: '/characters/new' });
    });

    it('waits for Firebase to restore the session before deciding', async () => {
      setUp(null);
      let resolve!: (user: AppUser | null) => void;
      ready.mockReturnValueOnce(new Promise((r) => (resolve = r)));

      let decided = false;
      const result = runAuthGuard('/dashboard').then((r) => ((decided = true), r));
      await Promise.resolve();
      expect(decided).toBe(false);

      resolve(alice);
      expect(await result).toBe(true);
    });

    it('works end to end through the router', async () => {
      setUp(null);
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/dashboard');
      expect(TestBed.inject(Router).url).toBe(
        serialize(
          TestBed.inject(Router).createUrlTree(['/login'], {
            queryParams: { returnUrl: '/dashboard' },
          }),
        ),
      );
    });
  });

  describe('verifiedGuard', () => {
    it('lets a user with a verified email in (Google accounts arrive verified)', async () => {
      setUp(alice);
      expect(await runVerifiedGuard('/characters/new')).toBe(true);
    });

    it('sends an unverified user to /verify-email with a return URL', async () => {
      setUp(unverifiedAlice);
      const tree = (await runVerifiedGuard('/campaigns/new')) as UrlTree;
      expect(tree).toBeInstanceOf(UrlTree);
      expect(tree.root.children['primary'].segments.map((s) => s.path)).toEqual(['verify-email']);
      expect(tree.queryParams).toEqual({ returnUrl: '/campaigns/new' });
    });

    it('sends a signed-out user to sign-in', async () => {
      setUp(null);
      const tree = (await runVerifiedGuard('/campaigns/join')) as UrlTree;
      expect(tree.root.children['primary'].segments.map((s) => s.path)).toEqual(['login']);
      expect(tree.queryParams).toEqual({ returnUrl: '/campaigns/join' });
    });

    it('works end to end through the router', async () => {
      setUp(unverifiedAlice);
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/characters/new');
      const router = TestBed.inject(Router);
      expect(router.url).toBe(
        router.serializeUrl(
          router.createUrlTree(['/verify-email'], {
            queryParams: { returnUrl: '/characters/new' },
          }),
        ),
      );
    });
  });

  describe('guestGuard', () => {
    it('shows the sign-in page to a signed-out user', async () => {
      setUp(null);
      expect(await runGuestGuard('/dashboard')).toBe(true);
    });

    it('sends a signed-in user on to the return URL', async () => {
      setUp(alice);
      expect(serialize(await runGuestGuard('/characters/new'))).toBe('/characters/new');
    });

    it('sends a signed-in user to the dashboard when there is no return URL', async () => {
      setUp(alice);
      expect(serialize(await runGuestGuard())).toBe('/dashboard');
    });
  });
});

describe('safeReturnUrl', () => {
  it('keeps paths inside the app', () => {
    expect(safeReturnUrl('/characters/new')).toBe('/characters/new');
    expect(safeReturnUrl('/campaigns/join?code=abc')).toBe('/campaigns/join?code=abc');
  });

  it('falls back to the dashboard for missing or outside URLs', () => {
    expect(safeReturnUrl(null)).toBe('/dashboard');
    expect(safeReturnUrl('')).toBe('/dashboard');
    expect(safeReturnUrl('https://evil.example')).toBe('/dashboard');
    expect(safeReturnUrl('//evil.example')).toBe('/dashboard');
    expect(safeReturnUrl('/\\evil.example')).toBe('/dashboard');
  });
});
