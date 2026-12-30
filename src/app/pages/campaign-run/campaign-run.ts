import { Component, computed, effect, inject, input, OnInit, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PreparedList } from '../../encounters/prepared-list';
import { ArmoryDialogService } from '../../items/armory-dialog';
import { GiveDialogService } from '../../items/give-dialog';
import { OffersPanel } from '../../items/offers-panel';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { PartyCard } from '../campaign/party-card';
import { giftParty, PartyEntry, PartyWatch } from '../campaign/party-watch';
import { AddEnemies } from './add-enemies';
import { CreatureStatsService } from './creature-stats';
import { EncounterStore } from './encounter-store';
import { EnemyDialogService } from './enemy-dialog';
import { EnemyRoller } from './enemy-roller';
import { NotRolledPanel } from './not-rolled';
import { OrderPanel } from './order-panel';
import { PreparedPanel } from './prepared-panel';
import { RecentRolls } from './recent-rolls';

/**
 * The DM screen (/campaigns/:id/run, dmGuard): a full-screen work page for running a
 * session. The encounter's initiative ORDER is the main area (never a current turn or a
 * round counter: those are kept at the table, CLAUDE.md), with who hasn't rolled and the
 * Bestiary picker and the campaign's prepared encounters under it (a loaded one's name and
 * notes above the order, DM only); the party's live cards sit in a sidebar on desktops, a strip
 * above the order on tablets, and at the end on phones. Everything is live (onSnapshot).
 */
@Component({
  selector: 'app-campaign-run',
  imports: [
    AddEnemies,
    NotRolledPanel,
    OffersPanel,
    OrderPanel,
    Panel,
    PartyCard,
    PreparedPanel,
    RecentRolls,
    RouterLink,
  ],
  providers: [
    EncounterStore,
    CreatureStatsService,
    EnemyDialogService, EnemyRoller, PartyWatch, PreparedList],
  templateUrl: './campaign-run.html',
  styleUrl: './campaign-run.scss',
})
export class CampaignRunPage implements OnInit {
  /** The route's :id. */
  readonly id = input.required<string>();

  protected readonly store = inject(EncounterStore);
  private readonly partyWatch = inject(PartyWatch);
  private readonly confirm = inject(ConfirmService);
  protected readonly armory = inject(ArmoryDialogService);
  private readonly giveDialog = inject(GiveDialogService);
  private readonly prepared = inject(PreparedList);

  /** The prepared encounters loaded into the running one, with their live notes. */
  protected readonly loadedNotes = computed(() =>
    (this.store.loaded()?.loaded ?? []).map((l) => {
      const p = this.prepared.byId(l.preparedId);
      return { id: l.preparedId, name: p?.name ?? l.name, notes: p?.notes ?? null, deleted: !p };
    }),
  );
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
    this.prepared.open({ campaignId: this.id() });
  }

  /** Offers an item to the character; the player accepts or declines it on their sheet. */
  protected async give(row: PartyEntry): Promise<void> {
    const done = await this.giveDialog.give({
      campaignId: this.id(),
      party: giftParty(this.party()),
      to: row.playerId,
    });
    if (done) this.store.status.set(done);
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
