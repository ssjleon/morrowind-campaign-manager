import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { freeJoinCode } from '../../campaigns/join-code';
import { shownName } from '../../campaigns/join';
import { AuthService } from '../../core/auth.service';
import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import { CampaignSettings } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CampaignForm } from '../../shared/campaign-form/campaign-form';
import { DICE_RANDOM } from '../../shared/dice-random';
import { Panel } from '../../shared/panel/panel';

/**
 * Creating a campaign: the form, then the campaign and its join code are written in one
 * batch and the DM lands on the campaign's page.
 */
@Component({
  selector: 'app-campaign-new',
  imports: [CampaignForm, Panel, RouterLink],
  template: `
    <app-panel heading="Create a campaign" [level]="1">
      <p class="intro">
        You'll be the DM. Players join with a code or an invite link; you accept or decline each
        request. Everything here can be changed later in the campaign's settings.
      </p>
      <app-campaign-form
        submitLabel="Create campaign"
        busyLabel="Creating…"
        [busy]="busy()"
        (save)="create($event)"
      >
        <a class="button" routerLink="/dashboard">Cancel</a>
      </app-campaign-form>
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
      max-width: 40rem;
      margin: 0 auto;
    }
    .intro {
      color: $color-text-muted;
    }
    .error {
      margin-top: $space-4;
      color: $color-error-text;
    }
  `,
})
export class CampaignNewPage {
  private readonly auth = inject(AuthService);
  private readonly backend = inject(CampaignBackend);
  private readonly router = inject(Router);
  private readonly random = inject(DICE_RANDOM);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async create(settings: CampaignSettings): Promise<void> {
    const user = this.auth.user();
    if (!user || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const code = await freeJoinCode((c) => this.backend.codeTaken(c), this.random);
      const id = await this.backend.newId();
      const dm = { uid: user.uid, name: shownName(user.displayName, 'The DM') };
      await withTimeout(this.backend.create(id, dm, settings, code));
      await this.router.navigate(['/campaigns', id]);
    } catch (error) {
      this.error.set(
        `Couldn't create the campaign: ${reportWriteError('Creating a campaign', error)}`,
      );
    } finally {
      this.busy.set(false);
    }
  }
}
