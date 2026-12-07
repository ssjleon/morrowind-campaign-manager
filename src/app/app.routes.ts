import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth.guard';

const APP_NAME = 'Unofficial Morrowind Campaign Manager';

// Each page is lazy-loaded (loadComponent): its code is downloaded only when the route
// is opened, which keeps the first download small.
export const routes: Routes = [
  {
    path: '',
    title: APP_NAME,
    loadComponent: () => import('./pages/home/home').then((m) => m.HomePage),
  },
  {
    path: 'login',
    title: `Sign in · ${APP_NAME}`,
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginPage),
  },
  {
    path: 'dashboard',
    title: `Dashboard · ${APP_NAME}`,
    canActivate: [authGuard],
    loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.DashboardPage),
  },
  // Placeholders until these features are built.
  ...[
    { path: 'characters/new', heading: 'Create a character' },
    { path: 'campaigns/new', heading: 'Run a campaign' },
    { path: 'campaigns/join', heading: 'Join a campaign' },
  ].map(({ path, heading }) => ({
    path,
    title: `${heading} · ${APP_NAME}`,
    canActivate: [authGuard],
    data: { heading },
    loadComponent: () => import('./pages/coming-soon/coming-soon').then((m) => m.ComingSoonPage),
  })),
  { path: '**', redirectTo: '' },
];
