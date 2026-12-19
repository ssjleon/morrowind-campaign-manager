import { Component, effect, inject, input, OnInit, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { PartyCard } from '../campaign/party-card';
import { PartyWatch } from '../campaign/party-watch';
import { AddEnemies } from './add-enemies';
import { EncounterStore } from './encounter-store';
import { NotRolledPanel } from './not-rolled';
import { OrderPanel } from './order-panel';

/**
 * The DM screen (/campaigns/:id/run, dmGuard): a full-screen work page for running a
 * session. The encounter's initiative ORDER is the main area (never a current turn or a
 * round counter: those are kept at the table, CLAUDE.md), with who hasn't rolled and the
 * Bestiary picker under it; the party's live cards sit in a sidebar on desktops, a strip
 * above the order on tablets, and at the end on phones. Everything is live (onSnapshot).
 */
@Component({
  selector: 'app-campaign-run',
  imports: [AddEnemies, NotRolledPanel, OrderPanel, Panel, PartyCard, RouterLink],
  providers: [EncounterStore, PartyWatch],
  templateUrl: './campaign-run.html',
  styleUrl: './campaign-run.scss',
})
export class CampaignRunPage implements OnInit {
  /** The route's :id. */
  readonly id = input.required<string>();

  protected readonly store = inject(EncounterStore);
  private readonly partyWatch = inject(PartyWatch);
  private readonly confirm = inject(ConfirmService);
  protected readonly party = this.partyWatch.party;
  protected readonly partyDataError = this.partyWatch.dataError;

  constructor() {
    // The party's characters, live as members come and go.
    effect(() => {
      const c = this.store.campaign();
      const members = c && c.status === 'active' ? c.members : {};
      untracked(() => this.partyWatch.follow(members));
    });
  }

  ngOnInit(): void {
    this.store.open(this.id());
  }

  protected async end(): Promise<void> {
    const count = this.store.entries().length;
    const ok = await this.confirm.ask({
      title: 'End the encounter?',
      message:
        count > 0
          ? `The initiative order (${count} ${count === 1 ? 'entry' : 'entries'}) is cleared for everyone. Hidden enemies are gone too.`
          : 'The encounter ends for everyone.',
      confirmLabel: 'End encounter',
      cancelLabel: 'Keep it running',
    });
    if (ok) await this.store.end();
  }
}
