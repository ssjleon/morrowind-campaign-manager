import { Component, computed, inject, signal } from '@angular/core';
import { POOLS, PoolName } from '../../../rules/resources';
import { formatBonus } from '../../../rules/roll-parts';
import { rollDie } from '../../../rules/dice';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { Panel } from '../../../shared/panel/panel';
import { ResourceBar } from '../../../shared/resource-bar/resource-bar';
import {
  ActionResult,
  damagePool,
  hitDieSides,
  POOL_LABEL,
  restorePool,
  takeLongRest,
  takeShortRest,
} from '../logic/actions';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { AmountAction, AmountControl } from './amount-control';

/**
 * Health, Magicka and Fatigue: the bars, Damage / Restore with a typed amount, Fortify,
 * and the hit dice with the short and long rest buttons.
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

      <section class="rests" aria-label="Rests">
        <p class="hit-dice">
          Hit dice: {{ view().hitDice.available }} of {{ view().hitDice.total }} ({{
            view().hitDice.die
          }})
        </p>
        <div class="controls">
          <label for="rest-dice">Spend</label>
          <select id="rest-dice" [value]="dice()" (change)="onDice($event)">
            @for (n of diceChoices(); track n) {
              <option [value]="n">{{ n }} {{ n === 1 ? 'die' : 'dice' }}</option>
            }
          </select>
          <button type="button" class="small" (click)="shortRest()">Short rest</button>
          <button type="button" class="small" (click)="longRest()">Long rest</button>
        </div>
        @if (message(); as m) {
          <p class="message" [class.field-error]="m.problem" role="status">{{ m.text }}</p>
        }
      </section>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .pool + .pool,
    .rests {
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
    .note,
    .hit-dice {
      @include muted-small;
    }
    .hit-dice {
      margin: 0 0 $space-2;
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
    .rests .controls {
      align-items: center;
    }
    select {
      min-height: $touch-target-compact;
    }
    .small {
      @include small-button;
    }
    .message {
      margin: $space-2 0 0;
    }
  `,
})
export class ResourcesPanel {
  private readonly store = inject(SheetStore);
  private readonly confirm = inject(ConfirmService);
  private readonly random = inject(DICE_RANDOM);
  protected readonly ui = inject(SheetUi);

  protected readonly view = computed(() => this.store.view()!);
  protected readonly pools = POOLS;
  protected readonly bonus = formatBonus;
  protected readonly label = POOL_LABEL;
  protected readonly actions = Object.fromEntries(
    POOLS.map((pool) => [pool, this.poolActions(pool)]),
  ) as Record<PoolName, AmountAction[]>;

  protected readonly dice = signal(0);
  protected readonly diceChoices = computed(() =>
    Array.from({ length: this.view().hitDice.available + 1 }, (_, n) => n),
  );
  protected readonly message = signal<{ text: string; problem: boolean } | null>(null);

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
    this.message.set(null);
    return this.store.apply(action());
  }

  protected onDice(event: Event): void {
    this.dice.set(Number((event.target as HTMLSelectElement).value));
  }

  protected shortRest(): void {
    const count = Math.min(this.dice(), this.view().hitDice.available);
    const sides = hitDieSides(this.view());
    const rolls = Array.from({ length: count }, () => rollDie(sides, this.random));
    this.finish(takeShortRest(this.state(), this.view(), rolls));
    this.dice.set(0);
  }

  protected async longRest(): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Take a long rest?',
      message:
        'Health, fatigue, hit dice and powers come back (magicka too, except for The Atronach). Fortify effects stay.',
      confirmLabel: 'Long rest',
    });
    if (!ok) return;
    const problem = this.store.apply(takeLongRest(this.state(), this.view()));
    if (problem) {
      this.message.set({ text: problem, problem: true });
      return;
    }
    // Enchanted items regain 1 use (2 when proficient in Enchant); a short rest gives none.
    const chargeProblem = await this.store.longRestCharges();
    this.message.set(
      chargeProblem
        ? { text: `Rested, but the item uses weren't restored: ${chargeProblem}`, problem: true }
        : { text: 'Long rest taken.', problem: false },
    );
  }

  private finish(result: ActionResult): void {
    const problem = this.store.apply(result);
    this.message.set(
      problem
        ? { text: problem, problem: true }
        : { text: 'log' in result ? result.log.text : '', problem: false },
    );
  }
}
