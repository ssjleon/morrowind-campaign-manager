import { Route } from '@angular/router';
import { routes } from './app.routes';
import { authGuard, verifiedGuard } from './core/auth.guard';

// Every page has a background except full-screen work pages (the character sheet, and later
// the DM screen). Add a new work page here, and only a work page.
const WORK_PAGES = ['characters/:id', 'campaigns/:campaignId/party/:id', 'campaigns/:id/run'];

describe('routes', () => {
  const pages = routes.filter((route: Route) => route.loadComponent || route.component);

  it('turns the background on for every page except the work pages', () => {
    expect(pages.length).toBeGreaterThan(10);
    for (const route of pages) {
      const wanted = !WORK_PAGES.includes(route.path!);
      expect(route.data?.['background'] === true, route.path).toBe(wanted);
    }
  });

  it('opens the Armory to signed-in, verified users, with a background', () => {
    const armory = routes.find((route) => route.path === 'armory')!;
    expect(armory.canActivate).toEqual([authGuard, verifiedGuard]);
    expect(armory.data).toEqual({ background: true });
    expect(armory.title).toContain('Armory');
  });

  it('still has every work page', () => {
    for (const path of WORK_PAGES) {
      expect(pages.some((route) => route.path === path)).toBe(true);
    }
  });
});
