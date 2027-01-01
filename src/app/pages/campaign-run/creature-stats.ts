import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, Injector } from '@angular/core';
import { BestiaryService } from '../../encounters/bestiary.service';
import { PoolsForm } from '../../encounters/pools-form';
import { StatBlockView } from '../../encounters/stat-block';
import { sidePanelConfig } from '../../encounters/stat-block-dialog';
import { CREATURE_LABEL } from '../../rules/creatures';
import { EnemyBar } from '../../shared/enemy-bar';
import { PartyWatch } from '../campaign/party-watch';

/**
 * A player's summon, companion or controlled creature on the DM screen, live and read only: its real Health and the
 * stat block with its owner's numbers, worked out from the player's character. Only the player
 * changes its Health, magicka and fatigue, and rolls for it.
 */
@Component({
  selector: 'app-creature-stats',
  imports: [EnemyBar, PoolsForm, StatBlockView],
  template: `
    <div class="panel">
      <div class="bar">
        <button type="button" class="small" id="creature-stats-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the stat block</span>
        </button>
      </div>
      @if (creature(); as c) {
        @if (c.stats; as s) {
          <section class="live" aria-label="Health, magicka and fatigue">
            <p class="health">
              <span
                >Health {{ s.health }} / {{ s.max
                }}{{ c.effect.temp ? ' (+' + c.effect.temp + ' temporary)' : '' }}</span
              >
              <app-enemy-bar [bar]="s.bar" [collapsed]="s.pools.collapsed" />
            </p>
            <app-pools-form [name]="c.name" [pools]="s.pools" [readOnly]="true" />
            <p>
              {{ label[c.effect.kind] }} · {{ c.effect.source
              }}{{ c.effect.duration ? ' · lasts ' + c.effect.duration : '' }}
            </p>
            <p>Its player keeps its Health, magicka and fatigue, and rolls for it.</p>
          </section>
          <app-stat-block [block]="s.block" headingId="stat-block-title" />
        } @else {
          <h2 id="stat-block-title">{{ c.name }}</h2>
          <p role="status">
            {{
              bestiary.state() === 'error'
                ? "Couldn't load the Bestiary. Close this and try again."
                : 'Loading the Bestiary…'
            }}
          </p>
        }
      } @else {
        <h2 id="stat-block-title">Not there</h2>
        <p>This creature is gone, or its player's character couldn't be read.</p>
      }
    </div>
  `,
  styleUrls: ['../../encounters/side-panel.scss', './enemy-dialog.scss'],
})
export class CreatureStats {
  protected readonly ref = inject(DialogRef);
  protected readonly bestiary = inject(BestiaryService);
  protected readonly label = CREATURE_LABEL;
  private readonly id = inject<string>(DIALOG_DATA);
  private readonly party = inject(PartyWatch);
  protected readonly creature = computed(() => this.party.creature(this.id));
}

@Injectable()
export class CreatureStatsService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  private readonly bestiary = inject(BestiaryService);

  /** Opens the stat block of the creature behind the order's entry `id`. */
  open(id: string): void {
    void this.bestiary.load();
    this.dialog.open(CreatureStats, {
      ...sidePanelConfig(this.injector),
      data: id,
      injector: this.injector,
      autoFocus: '#creature-stats-close',
    });
  }
}
