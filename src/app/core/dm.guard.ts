/**
 * The guard of DM-only campaign pages (/campaigns/:id, /campaigns/:id/run, /campaigns/:campaignId/party/:id): only the campaign's DM
 * (campaign.dmId == uid) gets in; anyone else goes to the dashboard with a notice.
 *
 * The campaign backend (and with it Firestore) is loaded with a dynamic import(): this file
 * is in the first download (app.routes.ts), Firestore must not be.
 */
import { inject, Injector } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { NoticeService } from './notice.service';

export const NOT_YOUR_CAMPAIGN = "That campaign doesn't exist, or you don't run it.";

export const dmGuard: CanActivateFn = async (route) => {
  // inject() only works before the first await.
  const auth = inject(AuthService);
  const router = inject(Router);
  const notice = inject(NoticeService);
  const injector = inject(Injector);
  const user = await auth.ready();
  // /campaigns/:id, or /campaigns/:campaignId/party/:id (there :id is the character).
  const id = route.paramMap.get('campaignId') ?? route.paramMap.get('id');
  if (!user || !id) return router.parseUrl('/dashboard');
  try {
    const { CampaignBackend } = await import('../services/campaign-backend');
    const campaign = await injector.get(CampaignBackend).get(id);
    if (campaign?.dmId === user.uid) return true;
  } catch (error) {
    // Offline or blocked: let the page open and show its own error and Try again.
    if ((error as { code?: string }).code !== 'permission-denied') return true;
  }
  notice.show(NOT_YOUR_CAMPAIGN);
  return router.parseUrl('/dashboard');
};
