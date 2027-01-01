import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, forwardRef, inject, Injectable, Injector } from '@angular/core';
import { StatRoll } from '../../campaigns/enemy-rolls';
import { enemyCantAct, healthLine } from '../../campaigns/enemy-actions';
import { lootText } from '../../campaigns/loot';
import { LootDialogService } from '../../items/loot-dialog';
import { LastRoll } from '../../encounters/last-roll';
import { PoolsForm } from '../../encounters/pools-form';
import { CostControls, StatBlockView } from '../../encounters/stat-block';
import { sidePanelConfig } from '../../encounters/stat-block-dialog';
import { healthBar } from '../../rules/enemy-health';
import { EnemyBar } from '../../shared/enemy-bar';
import { giftParty, PartyWatch } from '../campaign/party-watch';
import { EncounterStore, OrderRow } from './encounter-store';
import { EnemyConditions } from './enemy-conditions';
import { EnemyHealthForm } from './enemy-health-form';
import { EnemyRoller } from './enemy-roller';

/**
 * An enemy's full stat block on the DM screen, live: its Health (exact, with the bar players
 * see), Damage / Heal, its magicka and fatigue (Spend, Restore, Regain, and a button at every
 * printed cost), its conditions, and every attack, spell, check, save and skill as a
 * roll button; the last result stays at the bottom. Full screen on phones, a panel on the
 * right from tablets up. It follows the order live and says so when the enemy is gone.
 */
@Component({
  selector: 'app-enemy-dialog',
  imports: [EnemyBar, EnemyConditions, EnemyHealthForm, LastRoll, PoolsForm, StatBlockView],
  template: `
    <div class="panel">
      <div class="bar">
        <button type="button" class="small" id="enemy-dialog-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the stat block</span>
        </button>
      </div>
      @let row = this.row();
      @if (!row) {
        <h2 id="stat-block-title">Not in the order</h2>
        <p>This enemy is no longer in the order.</p>
      } @else if (block(); as b) {
        <section class="live" aria-label="Health, magicka, fatigue and conditions">
          <p class="who">
            {{ row.name }}{{ row.revealed ? '' : ' (hidden from players: ' + row.publicName + ')' }}
          </p>
          @if (row.health; as h) {
            <p class="health">
              <span>Health {{ line() }}</span>
              <app-enemy-bar [bar]="bar()" [state]="h.state" [collapsed]="row.collapsed" />
            </p>
          }
          <app-enemy-health-form [rowId]="row.id" idPrefix="dialog-health" />
          @if (row.pools; as p) {
            <app-pools-form
              idPrefix="dialog-pools"
              [name]="row.name"
              [pools]="p"
              [busy]="poolsBusy()"
              [result]="poolResult()"
              (changed)="store.changePools(row.id, $event.change, $event.key)"
            />
          }
          <details class="conditions">
            <summary>
              Conditions{{
                row.health?.conditions?.length ? ' (' + row.health!.conditions.length + ')' : ''
              }}
            </summary>
            <app-enemy-conditions [rowId]="row.id" />
          </details>
          <button type="button" class="small" (click)="dialogs.loot(row)">Give loot…</button>
        </section>
        <app-stat-block
          [block]="b"
          [rollable]="true"
          headingId="stat-block-title"
          [costs]="costs()"
          (rolled)="roll($event)"
          (paid)="store.changePools(row.id, { kind: 'pay', cost: $event.cost }, $event.key)"
        />
        @if (roller.last(); as r) {
          <app-last-roll [roll]="r" />
        }
      } @else {
        <h2 id="stat-block-title">{{ row.name }}</h2>
        <p role="status">Loading the Bestiary…</p>
      }
    </div>
  `,
  styleUrls: ['../../encounters/side-panel.scss', './enemy-dialog.scss'],
})
export class EnemyDialog {
  protected readonly ref = inject(DialogRef);
  private readonly id = inject<string>(DIALOG_DATA);
  protected readonly store = inject(EncounterStore);
  protected readonly roller = inject(EnemyRoller);
  protected readonly dialogs = inject(forwardRef(() => EnemyDialogService));

  protected readonly row = computed(() =>
    this.store.rows().find((r) => r.id === this.id && r.kind === 'enemy'),
  );
  protected readonly block = computed(() => {
    const row = this.row();
    return row ? this.store.blockOf(row) : null;
  });
  protected readonly line = computed(() => {
    const h = this.row()?.health;
    return h ? healthLine(h) : '';
  });
  protected readonly bar = computed(() => {
    const h = this.row()?.health;
    return h ? healthBar(h.health, h.maxHealth) : 100;
  });

  protected readonly poolsBusy = computed(
    () => !!this.store.busy() || this.store.poolsSaving().has(this.id),
  );
  protected readonly poolResult = computed(() => {
    const r = this.store.poolResult();
    return r?.id === this.id ? r : null;
  });
  protected readonly costs = computed<CostControls | null>(() => {
    const row = this.row();
    if (!row?.pools || !row.health) return null;
    return {
      pools: row.pools,
      cantAct: enemyCantAct(row.health, row.pools, this.store.conditionRules()),
      busy: this.poolsBusy(),
      result: this.poolResult(),
    };
  });

  protected roll(request: StatRoll): void {
    const row = this.row();
    const block = this.block();
    if (!row?.pools || !block) return;
    const conditions = (row.health?.conditions ?? []).map((c) => c.id);
    void this.roller.roll({ name: row.name, block, conditions, pools: row.pools }, request);
  }
}

@Injectable()
export class EnemyDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  private readonly store = inject(EncounterStore);
  private readonly partyWatch = inject(PartyWatch);
  private readonly lootDialog = inject(LootDialogService);

  /** Opens the live stat block of the order row `id` (the page's store and roller). */
  open(id: string): void {
    this.dialog.open(EnemyDialog, {
      ...sidePanelConfig(this.injector),
      data: id,
      injector: this.injector,
      autoFocus: '#enemy-dialog-close',
    });
  }

  /** "Give loot" of an enemy in the order, dead ones too: its Bestiary loot line. */
  loot(row: OrderRow): void {
    const block = this.store.blockOf(row);
    const campaign = this.store.campaign();
    if (!block || !campaign) return;
    this.lootDialog.open({
      campaignId: campaign.id,
      party: giftParty(this.partyWatch.party()),
      enemy: row.name,
      loot: lootText(block),
    });
  }
}
