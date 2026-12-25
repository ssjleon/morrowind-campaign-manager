import { Component, computed, inject, signal } from '@angular/core';
import {
  DAMAGE_TYPES,
  DamageType,
  netDefenseReason,
  netDefenseTitle,
} from '../../../rules/defenses';
import { POOLS, PoolName } from '../../../rules/resources';
import { formatBonus, formatParts } from '../../../rules/roll-parts';
import { fortifyText } from '../logic/fortify-text';
import { resourceIcon } from '../../../shared/art/art';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { Panel } from '../../../shared/panel/panel';
import { ResourceBar } from '../../../shared/resource-bar/resource-bar';
import { ActionResult, damagePool, POOL_LABEL, regainFatigue, restorePool } from '../logic/actions';
import { PoolView } from '../logic/derive';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { AmountAction, AmountControl } from './amount-control';

/**
 * Health, Magicka and Fatigue: the bars, Damage / Restore with a typed amount, Fortify and
 * the fatigue band. The hit dice and rests are in the header (`app-rests-control`).
 */
@Component({
  selector: 'app-resources-panel',
  imports: [Panel, ResourceBar, AmountControl, InfoTip],
  template: `
    <app-panel heading="Resources" collapseKey="resources">
      @for (pool of pools; track pool) {
        @let p = view().pools[pool];
        <section class="pool" [attr.aria-label]="label[pool]">
          <div class="top">
            <img [src]="resourceIcon(pool)" alt="" width="48" height="48" />
            <div class="meter">
              <div class="head">
                <app-info-tip class="name" [label]="label[pool]" [text]="explanation(pool)" />
                @if (p.fortify || p.items.length) {
                  <span class="note">max {{ p.baseMax }}{{ changes(p) }}</span>
                }
                @if (pool === 'health' && view().tempHealth) {
                  <span class="note temp">+{{ view().tempHealth }} temporary</span>
                }
              </div>
              <app-resource-bar [kind]="pool" [current]="p.current" [max]="p.max" />
            </div>
          </div>
          @if (pool === 'health') {
            @if (!store.readOnly()) {
              <div class="type-row">
                <label for="damage-type">Damage type</label>
                <select id="damage-type" (change)="setType($any($event.target).value)">
                  <option value="" [selected]="!damageType()">Any (no defenses)</option>
                  @for (t of damageTypes; track t) {
                    <option [value]="t" [selected]="t === damageType()">{{ t }}</option>
                  }
                </select>
              </div>
              @if (view().halveDamage; as name) {
                <label class="type-row">
                  <input
                    type="checkbox"
                    [checked]="halve()"
                    (change)="halve.set($any($event.target).checked)"
                  />
                  Halve it ({{ name }}, your reaction)
                </label>
              }
              @if (view().pools.health.current === 0) {
                <label class="type-row">
                  <input
                    type="checkbox"
                    [checked]="critical()"
                    (change)="critical.set($any($event.target).checked)"
                  />
                  Critical hit (2 failed death saves)
                </label>
              }
            }
            @if (defenses().length) {
              <ul class="defenses" aria-label="Defenses by damage type">
                @for (d of defenses(); track d.title) {
                  <li>
                    <strong>{{ d.title }}</strong> {{ d.reason }}
                  </li>
                }
              </ul>
            }
            @for (n of view().featureNotes.ac; track n) {
              <p class="note">{{ n }}</p>
            }
          }
          <div class="controls">
            @if (!store.readOnly()) {
              <app-amount-control [label]="label[pool]" [actions]="actions[pool]" />
            }
            <span class="fortify-group">
              @if (!store.readOnly()) {
                <button type="button" class="small" (click)="ui.openFortify(pool)">
                  Fortify<span class="visually-hidden"> {{ label[pool] }}</span>
                </button>
              }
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
          @if (pool === 'fatigue') {
            <p class="regain">
              @if (!store.readOnly()) {
                <button
                  type="button"
                  class="small"
                  [attr.aria-disabled]="!!regainProblem()"
                  aria-describedby="regain-problem"
                  (click)="regain()"
                >
                  Regain {{ view().fatigueRecovery.amount
                  }}<span class="visually-hidden"> fatigue, at the end of your turn</span>
                </button>
              }
              <app-info-tip
                [label]="
                  store.readOnly()
                    ? 'Regains ' + view().fatigueRecovery.amount + ' a turn'
                    : 'At the end of your turn'
                "
                [text]="regainText()"
                extra="A short or long rest restores it all."
              />
              <span class="note" id="regain-problem">{{ regainProblem() ?? '' }}</span>
            </p>
          }
          @if (pool === 'health' && lastDamage(); as text) {
            <p class="note" role="status">{{ text }}</p>
          }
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
    // The icon, as tall as the name and the bar beside it.
    .top {
      display: flex;
      align-items: flex-end;
      gap: $space-2;
      img {
        flex: none;
      }
    }
    .meter {
      flex: 1;
      min-width: 0;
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
      margin: $space-1 0 0;
    }
    .defenses {
      @include plain-list;
      @include muted-small;
      margin-top: $space-2;
      strong {
        color: $color-text;
      }
    }
    .head .note {
      margin: 0;
    }
    .temp {
      color: $color-heading;
    }
    .type-row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
      margin-top: $space-2;
      select {
        text-transform: capitalize;
      }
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
    .regain {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
      margin: $space-2 0 0;
      .note {
        margin: 0;
      }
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
  protected readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);

  protected readonly view = computed(() => this.store.view()!);
  protected readonly pools = POOLS;
  protected readonly resourceIcon = resourceIcon;
  protected readonly bonus = formatBonus;
  /** " +5 fortified, +15 Keening" after the maximum without them. */
  protected changes(pool: PoolView): string {
    return ` ${fortifyText(pool).join(', ')}`;
  }
  protected readonly label = POOL_LABEL;
  protected readonly damageTypes = DAMAGE_TYPES;
  protected readonly damageType = signal<DamageType | null>(null);
  protected readonly halve = signal(false);
  /** Damage at 0 Health from a critical hit: two failed death saves. */
  protected readonly critical = signal(false);
  /** What the last Health damage did after defenses and temporary Health. */
  protected readonly lastDamage = signal<string | null>(null);
  protected readonly defenses = computed(() =>
    this.view().netDefenses.map(({ type, net }) => ({
      title: netDefenseTitle(type, net),
      reason: netDefenseReason(net),
    })),
  );
  protected readonly actions = Object.fromEntries(
    POOLS.map((pool) => [pool, this.poolActions(pool)]),
  ) as Record<PoolName, AmountAction[]>;

  /** Why Regain can't do anything now, or null. */
  protected readonly regainProblem = computed(() => {
    const { fatigueRecovery, pools } = this.view();
    if (fatigueRecovery.problem) return fatigueRecovery.problem;
    return pools.fatigue.current >= pools.fatigue.max ? 'Fatigue is already full' : null;
  });
  /** "Base 1 + End 2 + Burdened -1 = 2". */
  protected readonly regainText = computed(() => {
    const { amount, parts, problem } = this.view().fatigueRecovery;
    return parts.length ? `${formatParts(parts)} = ${amount}` : problem!;
  });

  protected regain(): void {
    if (!this.regainProblem()) this.run(() => regainFatigue(this.state(), this.view()));
  }

  /** What the pool is, in the Basic Rules' words. */
  protected explanation(pool: PoolName): string {
    return this.store.data()!.skills.derivedAttributes.find((d) => d.id === pool)!.description;
  }

  private poolActions(pool: PoolName): AmountAction[] {
    return [
      {
        label: 'Damage',
        run: (n) => {
          const result = damagePool(
            this.state(),
            this.view(),
            pool,
            n,
            pool === 'health' ? this.damageType() : null,
            pool === 'health' && this.halve(),
            pool === 'health' && this.critical(),
          );
          if (pool === 'health') this.halve.set(false);
          const problem = this.run(() => result);
          if (pool === 'health' && !problem && 'log' in result) {
            this.critical.set(false);
            const log = result.log;
            this.lastDamage.set(log.detail ? `${log.text} (${log.detail})` : log.text);
          }
          return problem;
        },
      },
      {
        label: 'Restore',
        run: (n) => {
          const problem = this.run(() => restorePool(this.state(), this.view(), pool, n));
          if (pool === 'health' && !problem) this.critical.set(false);
          return problem;
        },
      },
    ];
  }

  protected setType(value: string): void {
    this.damageType.set((value || null) as DamageType | null);
  }

  private state() {
    return this.store.state()!;
  }

  private run(action: () => ActionResult): string | null {
    return this.store.apply(action());
  }
}
