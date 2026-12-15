import { Routes } from '@angular/router';
import { authGuard, guestGuard, verifiedGuard } from './core/auth.guard';
import { dmGuard } from './core/dm.guard';
import { unsavedChangesGuard } from './core/unsaved-changes.guard';

const APP_NAME = 'Unofficial Morrowind Campaign Manager';

// Background screenshots are opt-in per route. Only overview pages (home, account pages,
// dashboard, character creation, joining a campaign) turn them on; the character sheet and every DM / campaign
// management page stay plain. A route without this data is plain.
const background = { background: true };

// Each page is lazy-loaded (loadComponent): its code is downloaded only when the route
// is opened, which keeps the first download small.
export const routes: Routes = [
  {
    path: '',
    title: APP_NAME,
    data: background,
    loadComponent: () => import('./pages/home/home').then((m) => m.HomePage),
  },
  {
    path: 'login',
    title: `Sign in · ${APP_NAME}`,
    canActivate: [guestGuard],
    data: background,
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginPage),
  },
  {
    path: 'dashboard',
    title: `Dashboard · ${APP_NAME}`,
    canActivate: [authGuard],
    data: background,
    loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.DashboardPage),
  },
  // Account settings and deletion. No verifiedGuard: unverified accounts can delete
  // themselves too. Plain (no background): not an overview page.
  {
    path: 'account',
    title: `Account · ${APP_NAME}`,
    canActivate: [authGuard],
    loadComponent: () => import('./pages/account/account').then((m) => m.AccountPage),
  },
  {
    path: 'verify-email',
    title: `Verify your email · ${APP_NAME}`,
    canActivate: [authGuard],
    data: background,
    loadComponent: () => import('./pages/verify-email/verify-email').then((m) => m.VerifyEmailPage),
  },
  // Character creation: a new character, or resuming a draft. Background on (an overview
  // page); canDeactivate asks before leaving with unsaved changes.
  ...['characters/new', 'characters/:id/create'].map((path) => ({
    path,
    title: `Create a character · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    canDeactivate: [unsavedChangesGuard],
    data: background,
    loadComponent: () =>
      import('./pages/character-creation/character-creation').then((m) => m.CharacterCreationPage),
  })),
  // The character sheet stays plain (no background) and uses the full page width.
  // canDeactivate asks before leaving while a change is still being saved.
  {
    path: 'characters/:id',
    title: `Character · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { fullWidth: true },
    loadComponent: () =>
      import('./pages/character-sheet/character-sheet').then((m) => m.CharacterSheetPage),
  },
  // The Spellbook: public (signed out too), plain. With ?character=:id the owner of that
  // character can buy and add spells; the page checks the owner itself.
  {
    path: 'spellbook',
    title: `Spellbook · ${APP_NAME}`,
    loadComponent: () => import('./pages/spellbook/spellbook').then((m) => m.SpellbookPage),
  },
  // Campaigns. Management pages stay plain (no background). /campaigns/:id is the DM's
  // page: dmGuard lets only the campaign's DM in.
  {
    path: 'campaigns/new',
    title: `Create a campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    loadComponent: () => import('./pages/campaign-new/campaign-new').then((m) => m.CampaignNewPage),
  },
  { path: 'campaigns/join', redirectTo: 'join' },
  {
    path: 'campaigns/:id',
    title: `Campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard, dmGuard],
    loadComponent: () => import('./pages/campaign/campaign').then((m) => m.CampaignPage),
  },
  // Joining with a code, or an invite link (/join/<code>). Signed-out users sign in first
  // (authGuard's returnUrl brings them back). An overview page: background on.
  ...['join', 'join/:code'].map((path) => ({
    path,
    title: `Join a campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () => import('./pages/join/join').then((m) => m.JoinPage),
  })),
  { path: '**', redirectTo: '' },
];
