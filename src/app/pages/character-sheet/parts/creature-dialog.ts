import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, Injector } from '@angular/core';
import { StatRoll } from '../../../campaigns/enemy-rolls';
import { LastRoll } from '../../../encounters/last-roll';
import { CostControls, StatBlockView } from '../../../encounters/stat-block';
import { sidePanelConfig } from '../../../encounters/stat-block-dialog';
import { CreatureActions, CreatureRoller } from '../creature-actions';
import { SheetStore } from '../sheet-store';
import { creatureCantAct } from '../logic/creature-pool-results';
import { CreatureHealth } from './creature-health';

/**
 * A summon's or companion's full stat block, live: its Health, magicka and fatigue, a button at
 * every printed cost, and every attack, check, save and
 * skill as a roll button; the last result stays at the bottom. The same block, colours and rolls
 * as the DM's (encounters/). Full screen on phones, a panel on the right from tablets up.
 */
@Component({
  selector: 'app-creature-dialog',
  imports: [CreatureHealth, LastRoll, StatBlockView],
  template: `
    <div class="panel">
      <div class="bar">
        <button type="button" class="small" id="creature-dialog-close" (click)="ref.close()">
          Close<span class="visually-hidden"> the stat block</span>
        </button>
      </div>
      @if (creature(); as c) {
        @if (c.stats; as s) {
          <app-creature-health [creature]="c" idPrefix="dialog-creature" />
          <app-stat-block
            [block]="s.block"
            [rollable]="true"
            headingId="stat-block-title"
            [costs]="costs()"
            (rolled)="roll($event)"
            (paid)="
              actions.changePools(c.effect.id, { kind: 'pay', cost: $event.cost }, $event.key)
            "
          />
          @if (roller.last(); as r) {
            <app-last-roll [roll]="r" />
          }
        } @else {
          <h2 id="stat-block-title">{{ c.name }}</h2>
          <p role="status">Loading the Bestiary…</p>
        }
      } @else {
        <h2 id="stat-block-title">Gone</h2>
        <p role="status">This creature is no longer with you.</p>
      }
    </div>
  `,
  styleUrl: '../../../encounters/side-panel.scss',
})
export class CreatureDialog {
  protected readonly ref = inject(DialogRef);
  private readonly id = inject<string>(DIALOG_DATA);
  private readonly store = inject(SheetStore);
  protected readonly actions = inject(CreatureActions);
  protected readonly roller = inject(CreatureRoller);
  protected readonly creature = computed(() => this.actions.find(this.id));

  protected readonly costs = computed<CostControls | null>(() => {
    const pools = this.creature()?.stats?.pools;
    if (!pools) return null;
    const result = this.actions.poolResult();
    return {
      pools,
      cantAct: creatureCantAct(pools, this.store.data()?.rules.conditions ?? []),
      busy: false,
      result: result?.id === this.id ? result : null,
    };
  });

  protected roll(request: StatRoll): void {
    const c = this.creature();
    if (!c?.stats) return;
    void this.roller.roll(
      { name: c.name, block: c.stats.block, conditions: [], pools: c.stats.pools },
      request,
    );
  }
}

@Injectable()
export class CreatureDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  private readonly roller = inject(CreatureRoller);

  open(id: string): void {
    this.roller.last.set(null);
    this.dialog.open(CreatureDialog, {
      ...sidePanelConfig(this.injector),
      data: id,
      injector: this.injector,
      autoFocus: '#creature-dialog-close',
    });
  }
}
