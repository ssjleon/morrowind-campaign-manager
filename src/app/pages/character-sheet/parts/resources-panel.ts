import { Component, computed, inject } from '@angular/core';
import { POOLS, PoolName } from '../../../rules/resources';
import { formatBonus } from '../../../rules/roll-parts';
import { Panel } from '../../../shared/panel/panel';
import { ResourceBar } from '../../../shared/resource-bar/resource-bar';
import { ActionResult, damagePool, POOL_LABEL, restorePool } from '../logic/actions';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { AmountAction, AmountControl } from './amount-control';

/**
 * Health, Magicka and Fatigue: the bars, Damage / Restore with a typed amount, Fortify and
 * the fatigue band. The hit dice and rests are in the header (`app-rests-control`).
 */
@Component({
  selector: 'app-resources-panel',
  imports: [Panel, ResourceBar, AmountControl],
  template: `
    <app-panel heading="Resources">
      @for (pool of pools; track pool) {
        @let p = view().pools[pool];
        <section class="pool" [attr.aria-label]="label[pool]">
          <div class="head">
            <span class="name">{{ label[pool] }}</span>
            @if (p.fortify) {
              <span class="note">max {{ p.baseMax }} + {{ p.fortify }} fortified</span>
            }
          </div>
          <app-resource-bar [kind]="pool" [current]="p.current" [max]="p.max" />
          <div class="controls">
            <app-amount-control [label]="label[pool]" [actions]="actions[pool]" />
            <span class="fortify-group">
              <button type="button" class="small" (click)="ui.openFortify(pool)">
                Fortify<span class="visually-hidden"> {{ label[pool] }}</span>
              </button>
              @if (pool === 'fatigue') {
                <span class="band" [class]="'band band-' + view().fatigueBand.toLowerCase()">
                  <span class="visually-hidden">Fatigue band: </span>{{ view().fatigueBand }}
                  @if (view().fatigueMod !== null) {
                    ({{ bonus(view().fatigueMod!) }})
                  }
                </span>
              }
            </span>
          </div>
        </section>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .pool + .pool {
      margin-top: $space-4;
    }
    .head {
      display: flex;
      justify-content: space-between;
      gap: $space-2;
      margin-bottom: $space-1;
    }
    .name {
      font-family: $font-heading;
      color: $color-heading;
    }
    .note {
      @include muted-small;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-start;
      margin-top: $space-2;
    }
    // Fortify and the fatigue band wrap together, so the band always sits right of Fortify
    // (in the free space when Fortify drops to its own line).
    .fortify-group {
      display: flex;
      flex: 1 0 auto;
      gap: $space-2;
      align-items: center;
    }
    // The band's name is always written, so the colour is only a second signal.
    .band {
      margin-left: auto;
      font-family: $font-heading;
      white-space: nowrap;
    }
    .band-fresh {
      color: $color-band-fresh;
    }
    .band-steady {
      color: $color-band-steady;
    }
    .band-winded {
      color: $color-band-winded;
    }
    .band-weary {
      color: $color-band-weary;
    }
    .band-collapsed {
      color: $color-band-collapsed;
    }
    .small {
      @include small-button;
    }
  `,
})
export class ResourcesPanel {
  private readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);

  protected readonly view = computed(() => this.store.view()!);
  protected readonly pools = POOLS;
  protected readonly bonus = formatBonus;
  protected readonly label = POOL_LABEL;
  protected readonly actions = Object.fromEntries(
    POOLS.map((pool) => [pool, this.poolActions(pool)]),
  ) as Record<PoolName, AmountAction[]>;

  private poolActions(pool: PoolName): AmountAction[] {
    return [
      {
        label: 'Damage',
        run: (n) => this.run(() => damagePool(this.state(), this.view(), pool, n)),
      },
      {
        label: 'Restore',
        run: (n) => this.run(() => restorePool(this.state(), this.view(), pool, n)),
      },
    ];
  }

  private state() {
    return this.store.state()!;
  }

  private run(action: () => ActionResult): string | null {
    return this.store.apply(action());
  }
}
