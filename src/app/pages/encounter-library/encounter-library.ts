import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { shownCount } from '../../campaigns/prepared-encounters';
import { AuthService } from '../../core/auth.service';
import { EnemySummary } from '../../encounters/enemy-summary';
import { PickDialogService } from '../../encounters/pick-dialog';
import { PreparedDialogService } from '../../encounters/prepared-dialog';
import { PreparedList } from '../../encounters/prepared-list';
import { PreparedEncounter, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';

type Item = WithId<PreparedEncounter>;

/**
 * The DM's encounter library (/encounters): prepared encounters not tied to a campaign,
 * reusable anywhere. Create, edit, duplicate, delete, and Copy to campaign (a copy: editing
 * one never changes the other). Only the owner reads it. A normal page with a background.
 */
@Component({
  selector: 'app-encounter-library',
  imports: [EnemySummary, Panel, RouterLink],
  templateUrl: './encounter-library.html',
  styleUrl: './encounter-library.scss',
  providers: [PreparedList],
})
export class EncounterLibraryPage {
  private readonly auth = inject(AuthService);
  private readonly campaigns = inject(CampaignBackend);
  private readonly editor = inject(PreparedDialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly picker = inject(PickDialogService);
  protected readonly list = inject(PreparedList);
  protected readonly copying = signal<string | null>(null);

  protected readonly items = computed(() =>
    this.list.items().map((item) => ({
      item,
      shown: shownCount(item.enemies),
    })),
  );

  constructor() {
    // The page is behind authGuard and verifiedGuard: open the list once the user is known.
    let opened = false;
    effect(() => {
      const user = this.auth.user();
      if (!user || opened) return;
      opened = true;
      untracked(() => this.list.open({ uid: user.uid }));
    });
  }

  protected create(): void {
    void this.editor.edit({ initial: null, save: (data) => this.list.save(null, data) });
  }

  protected edit(item: Item): void {
    void this.editor.edit({ initial: item, save: (data) => this.list.save(item.id, data) });
  }

  protected async remove(item: Item): Promise<void> {
    const ok = await this.confirm.ask({
      title: `Delete ${item.name}?`,
      message:
        'It is deleted from your library with its notes. Copies in your campaigns stay as they are.',
      confirmLabel: 'Delete',
    });
    if (ok) await this.list.remove(item);
  }

  /** Copy to campaign: pick one of the campaigns you run, then a copy goes there. */
  protected async copyToCampaign(item: Item): Promise<void> {
    const user = this.auth.user();
    if (!user || this.copying()) return;
    this.copying.set(item.id);
    let mine;
    try {
      mine = (await this.campaigns.listMine(user.uid)).filter((c) => c.status === 'active');
    } catch {
      this.list.error.set("Couldn't load your campaigns. Check your connection and try again.");
      return;
    } finally {
      this.copying.set(null);
    }
    mine.sort((a, b) => a.name.localeCompare(b.name));
    const id = await this.picker.pick({
      title: `Copy ${item.name} to a campaign`,
      message: 'A copy goes into the campaign; the one in your library stays as it is.',
      items: mine.map((c) => ({ id: c.id, label: c.name })),
      actionLabel: 'Copy here',
      empty: "You don't run any campaigns yet. Create one from your dashboard.",
    });
    const campaign = mine.find((c) => c.id === id);
    if (campaign) await this.list.copyTo({ campaignId: campaign.id }, item, campaign.name);
  }
}
