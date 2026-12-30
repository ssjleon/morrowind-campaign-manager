import { Routes } from '@angular/router';
import { authGuard, guestGuard, verifiedGuard } from './core/auth.guard';
import { dmGuard } from './core/dm.guard';
import { unsavedChangesGuard } from './core/unsaved-changes.guard';

const APP_NAME = 'Unofficial Morrowind Campaign Manager';

// Every page shows a background screenshot except full-screen work pages (the character
// sheet, and later the DM screen). Each route turns it on with this data; a route without it
// is plain. app.routes.spec.ts checks that only the work pages leave it out.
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
  // themselves too.
  {
    path: 'account',
    title: `Account · ${APP_NAME}`,
    canActivate: [authGuard],
    data: background,
    loadComponent: () => import('./pages/account/account').then((m) => m.AccountPage),
  },
  {
    path: 'verify-email',
    title: `Verify your email · ${APP_NAME}`,
    canActivate: [authGuard],
    data: background,
    loadComponent: () => import('./pages/verify-email/verify-email').then((m) => m.VerifyEmailPage),
  },
  // Character creation: a new character, or resuming a draft. canDeactivate asks before leaving with unsaved changes.
  ...['characters/new', 'characters/:id/create'].map((path) => ({
    path,
    title: `Create a character · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    canDeactivate: [unsavedChangesGuard],
    data: background,
    loadComponent: () =>
      import('./pages/character-creation/character-creation').then((m) => m.CharacterCreationPage),
  })),
  // The character sheet is a full-screen work page: plain (no background), the full width.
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
  // The Spellbook: public (signed out too). With ?character=:id the owner of that
  // character can buy and add spells; the page checks the owner itself.
  {
    path: 'spellbook',
    title: `Spellbook · ${APP_NAME}`,
    data: background,
    loadComponent: () => import('./pages/spellbook/spellbook').then((m) => m.SpellbookPage),
  },
  // Campaigns. /campaigns/:id is the DM's page (dmGuard lets only the campaign's DM in); it is
  // a normal page with a background. The DM screen (/campaigns/:id/run) stays plain.
  {
    path: 'campaigns/new',
    title: `Create a campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () => import('./pages/campaign-new/campaign-new').then((m) => m.CampaignNewPage),
  },
  { path: 'campaigns/join', redirectTo: 'join' },
  // The DM's encounter library: prepared encounters not tied to a campaign (normal page).
  {
    path: 'encounters',
    title: `Encounter library · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () =>
      import('./pages/encounter-library/encounter-library').then((m) => m.EncounterLibraryPage),
  },
  // Every Armory item, view only, for a DM's planning. The DM screen shows the same in a dialog.
  {
    path: 'armory',
    title: `Armory · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () => import('./pages/armory/armory').then((m) => m.ArmoryPage),
  },
  // The DM's custom items, usable in every campaign they run.
  {
    path: 'items',
    title: `My items · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () => import('./pages/item-library/item-library').then((m) => m.ItemLibraryPage),
  },
  {
    path: 'campaigns/:id',
    title: `Campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard, dmGuard],
    data: background,
    loadComponent: () => import('./pages/campaign/campaign').then((m) => m.CampaignPage),
  },
  // The party Journal, for the DM and the campaign's players (the page and the rules check it).
  {
    path: 'campaigns/:id/journal',
    title: `Party Journal · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    canDeactivate: [unsavedChangesGuard],
    data: background,
    loadComponent: () =>
      import('./pages/campaign-journal/campaign-journal').then((m) => m.CampaignJournalPage),
  },
  // The DM screen (campaigns part 3): running a session, the encounter's initiative order and
  // the party's live cards. A full-screen work page without a background, like the sheet.
  {
    path: 'campaigns/:id/run',
    title: `Run session · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard, dmGuard],
    data: { fullWidth: true },
    loadComponent: () => import('./pages/campaign-run/campaign-run').then((m) => m.CampaignRunPage),
  },
  // The DM's read-only view of a party member's sheet (campaigns part 2): the same sheet page
  // (campaignId input = DM mode), a full-screen work page like the player's sheet. dmGuard
  // reads :campaignId; the sheet itself checks the character is in that campaign.
  {
    path: 'campaigns/:campaignId/party/:id',
    title: `Party member · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard, dmGuard],
    data: { fullWidth: true },
    loadComponent: () =>
      import('./pages/character-sheet/character-sheet').then((m) => m.CharacterSheetPage),
  },
  // Joining with a code, or an invite link (/join/<code>). Signed-out users sign in first
  // (authGuard's returnUrl brings them back).
  ...['join', 'join/:code'].map((path) => ({
    path,
    title: `Join a campaign · ${APP_NAME}`,
    canActivate: [authGuard, verifiedGuard],
    data: background,
    loadComponent: () => import('./pages/join/join').then((m) => m.JoinPage),
  })),
  { path: '**', redirectTo: '' },
];
