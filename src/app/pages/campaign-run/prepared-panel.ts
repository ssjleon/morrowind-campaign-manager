import { Component, inject, signal } from '@angular/core';
import { enemySummary, LoadChoice, shownCount } from '../../campaigns/prepared-encounters';
import { EnemySummary } from '../../encounters/enemy-summary';
import { PickDialogService } from '../../encounters/pick-dialog';
import { PreparedDialogService } from '../../encounters/prepared-dialog';
import { PreparedList } from '../../encounters/prepared-list';
import { PreparedEncounter, WithId } from '../../models';
import { PreparedBackend } from '../../services/prepared-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { EncounterStore } from './encounter-store';

type Item = WithId<PreparedEncounter>;

/**
 * The campaign's prepared encounters on the DM screen (PreparedList, provided by the page):
 * Load (rolls the enemies' initiative into the order; with one running, Replace or Add as
 * reinforcements), Edit, Duplicate, Save to library, Delete, New, and From library…
 * Loading never changes the prepared encounter, so it can be run again.
 */
@Component({
  selector: 'app-prepared-panel',
  imports: [EnemySummary],
  template: `
    <div class="tools">
      <button type="button" class="button" [disabled]="!!list.busy()" (click)="create()">
        New encounter
      </button>
      <button
        type="button"
        class="button"
        [disabled]="!!list.busy() || fetching()"
        (click)="fromLibrary()"
      >
        {{ fetching() ? 'Opening your library…' : 'From library…' }}
      </button>
    </div>
    @switch (list.state()) {
      @case ('loading') {
        <p class="muted" role="status">Loading your prepared encounters…</p>
      }
      @case ('error') {
        <p class="problem" role="alert">
          Couldn't load your prepared encounters. Reload the page to try again.
        </p>
      }
      @default {
        @if (!list.items().length) {
          <p class="muted">
            No prepared encounters for this campaign yet. Prepare one in advance, or copy one in
            from your library.
          </p>
        }
        <ul class="items">
          @for (item of list.items(); track item.id) {
            <li>
              <h3 class="name">{{ item.name }}</h3>
              <p class="summary">
                <app-enemy-summary [enemies]="item.enemies" />
                @if (shown(item); as n) {
                  · {{ n }} shown to players
                }
              </p>
              <div class="actions">
                <button
                  type="button"
                  class="button-primary"
                  [disabled]="!!store.busy() || !!list.busy()"
                  [attr.aria-label]="'Load ' + item.name"
                  (click)="load(item)"
                >
                  {{ store.busy() === 'load:' + item.id ? 'Loading…' : 'Load' }}
                </button>
                <button
                  type="button"
                  class="small"
                  [disabled]="!!list.busy()"
                  [attr.aria-label]="'Edit ' + item.name"
                  (click)="edit(item)"
                >
                  Edit
                </button>
                <button
                  type="button"
                  class="small"
                  [disabled]="!!list.busy()"
                  [attr.aria-label]="'Duplicate ' + item.name"
                  (click)="list.duplicate(item)"
                >
                  Duplicate
                </button>
                <details class="more">
                  <summary [attr.aria-label]="'More for ' + item.name">More</summary>
                  <div class="more-actions">
                    <button
                      type="button"
                      class="small"
                      [disabled]="!!list.busy()"
                      (click)="toLibrary(item)"
                    >
                      Save to library
                    </button>
                    <button
                      type="button"
                      class="small danger"
                      [disabled]="!!list.busy()"
                      (click)="remove(item)"
                    >
                      Delete
                    </button>
                  </div>
                </details>
              </div>
            </li>
          }
        </ul>
      }
    }
    <p class="status" role="status">{{ list.status() }}</p>
    @if (list.error(); as e) {
      <p class="problem" role="alert">{{ e }}</p>
    }
  `,
  styleUrl: './prepared-panel.scss',
})
export class PreparedPanel {
  protected readonly store = inject(EncounterStore);
  protected readonly list = inject(PreparedList);
  private readonly backend = inject(PreparedBackend);
  private readonly editor = inject(PreparedDialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly picker = inject(PickDialogService);
  protected readonly fetching = signal(false);

  protected shown = (item: Item) => shownCount(item.enemies);

  /** The DM's uid (this page is only for the campaign's DM). */
  private get uid(): string {
    return this.store.campaign()!.dmId;
  }

  protected async load(item: Item): Promise<void> {
    let choice: LoadChoice = null;
    if (this.store.running()) {
      const answer = await this.confirm.choose({
        title: `Load ${item.name}?`,
        message:
          'An encounter is running. Replace the current encounter (it ends, the order is ' +
          'cleared) or add these enemies to it as reinforcements?',
        choices: [
          { id: 'replace', label: 'Replace the current one', style: 'danger' },
          { id: 'add', label: 'Add as reinforcements', style: 'primary' },
        ],
      });
      if (!answer) return;
      choice = answer as LoadChoice;
    }
    await this.store.load(item, choice);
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
        'The prepared encounter and its notes are deleted. A copy in your library stays. ' +
        'Enemies already in the order stay too.',
      confirmLabel: 'Delete',
    });
    if (ok) await this.list.remove(item);
  }

  protected toLibrary(item: Item): void {
    void this.list.copyTo({ uid: this.uid }, item, 'your library');
  }

  protected async fromLibrary(): Promise<void> {
    this.fetching.set(true);
    let library: Item[];
    try {
      library = await this.backend.list({ uid: this.uid });
    } catch {
      this.list.error.set("Couldn't open your library. Check your connection and try again.");
      return;
    } finally {
      this.fetching.set(false);
    }
    library.sort((a, b) => a.name.localeCompare(b.name));
    const id = await this.picker.pick({
      title: 'Copy from your library',
      message: 'A copy goes into this campaign; the one in your library stays as it is.',
      items: library.map((p) => ({ id: p.id, label: p.name, detail: enemySummary(p.enemies) })),
      actionLabel: 'Copy here',
      empty: 'Your library is empty. Prepare encounters there from your dashboard.',
    });
    const picked = library.find((p) => p.id === id);
    if (picked)
      await this.list.copyTo({ campaignId: this.store.campaign()!.id }, picked, 'this campaign');
  }
}
