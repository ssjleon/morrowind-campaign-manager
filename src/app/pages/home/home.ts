import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { NoticeService } from '../../core/notice.service';
import {
  CampaignIllustration,
  CharacterIllustration,
  JoinIllustration,
} from '../../shared/illustrations/illustrations';

/**
 * The landing page. The three actions are plain links to guarded routes: a signed-out
 * user is sent by authGuard to /login with a returnUrl, and lands on that page after
 * signing in.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink, CharacterIllustration, CampaignIllustration, JoinIllustration],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class HomePage {
  protected readonly auth = inject(AuthService);
  /** A message from the previous page, e.g. after deleting the account. Shown once. */
  protected readonly notice = inject(NoticeService).take();

  protected readonly actions = [
    {
      illustration: 'character',
      link: '/characters/new',
      label: 'Create a character',
      text: 'Roll attributes and pick a race, birthsign and class.',
    },
    {
      illustration: 'campaign',
      link: '/campaigns/new',
      label: 'Run a campaign',
      text: 'Gather your players and manage the table as DM.',
    },
    {
      illustration: 'join',
      link: '/campaigns/join',
      label: 'Join a campaign',
      text: 'Bring a character into a campaign your DM runs.',
    },
  ];
}
