import { Component, computed, inject, signal } from '@angular/core';
import { rollDie } from '../../../rules/dice';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { parseDice, rollDamage } from '../../../rules/dice-expression';
import { entryOf } from '../../../rules/equipment';
import {
  ActionResult,
  hitDieSides,
  meditationFeature,
  songOfRestDice,
  takeLongRest,
  takeShortRest,
} from '../logic/actions';
import { meditationItemChange, meditationItems } from '../logic/armory-actions';
import { nameList, symptomsDue } from '../../../rules/diseases';
import { SheetStore } from '../sheet-store';

/**
 * The hit dice and the rests, in the header bar left of the AC shield: hit dice left, how
 * many to spend, Short rest and Long rest. The result shows under them (and in the log).
 */
@Component({
  selector: 'app-rests-control',
  template: `
    @let h = view().hitDice;
    <section class="rests" aria-label="Rests">
      <p class="hit-dice">
        Hit dice <span class="count">{{ h.available }}/{{ h.total }}</span> ({{ h.die }})
      </p>
      <div class="controls">
        <label class="visually-hidden" for="rest-dice">Hit dice to spend</label>
        <select id="rest-dice" [value]="dice()" (change)="onDice($event)">
          @for (n of diceChoices(); track n) {
            <option [value]="n">{{ n }} {{ n === 1 ? 'die' : 'dice' }}</option>
          }
        </select>
        <button type="button" class="small" (click)="shortRest()">Short rest</button>
        <button type="button" class="small" (click)="longRest()">Long rest</button>
      </div>
      @if (meditation(); as m) {
        <div class="extra">
          <label>
            <input
              type="checkbox"
              [checked]="meditate()"
              [disabled]="!m.ready"
              (change)="meditate.set($any($event.target).checked)"
            />
            Meditate{{ m.ready ? '' : ' (used until a long rest)' }}
          </label>
          @if (meditate() && items().length) {
            <label class="visually-hidden" for="meditate-item">Item to give a use back</label>
            <select id="meditate-item" (change)="itemId.set($any($event.target).value || null)">
              <option value="">No item</option>
              @for (i of items(); track i.item.id) {
                <option [value]="i.item.id" [selected]="i.item.id === itemId()">
                  {{ i.name }} +1 use
                </option>
              }
            </select>
          }
        </div>
      }
      @if (songDice(); as dice) {
        <label class="extra">
          <input
            type="checkbox"
            [checked]="song()"
            (change)="song.set($any($event.target).checked)"
          />
          Song of Rest (+{{ dice }} Health)
        </label>
      }
      @if (message(); as m) {
        <p class="message" [class.field-error]="m.problem" role="status">{{ m.text }}</p>
      }
    </section>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .rests {
      display: grid;
      gap: $space-1;
      justify-items: start;
    }
    .hit-dice,
    .message {
      margin: 0;
      @include muted-small;
    }
    .count {
      font-family: $font-heading;
      color: $color-heading;
    }
    .message {
      max-width: 18rem;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1;
      align-items: center;
    }
    // Only as wide as its longest option ("0 dice").
    select {
      width: auto;
      min-width: 0;
      min-height: $touch-target-compact;
      padding-block: 0;
      field-sizing: content;
      font-size: $font-size-small;
    }
    .extra {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1;
      align-items: center;
      @include muted-small;
    }
    .small {
      @include small-button;
    }
  `,
})
export class RestsControl {
  private readonly store = inject(SheetStore);
  private readonly confirm = inject(ConfirmService);
  private readonly random = inject(DICE_RANDOM);

  protected readonly view = computed(() => this.store.view()!);
  protected readonly dice = signal(0);
  protected readonly diceChoices = computed(() =>
    Array.from({ length: this.view().hitDice.available + 1 }, (_, n) => n),
  );
  protected readonly message = signal<{ text: string; problem: boolean } | null>(null);

  /** Mage Meditation: an option of the short rest, once per long rest. */
  protected readonly meditation = computed(() => {
    const feature = meditationFeature(this.view());
    return feature ? { feature, ready: !feature.uses || feature.uses.left > 0 } : null;
  });
  protected readonly meditate = signal(false);
  protected readonly itemId = signal<string | null>(null);
  protected readonly items = computed(() =>
    meditationItems(this.store.items(), (item) => entryOf(item, this.store.catalog())),
  );
  /** Bard Song of Rest's die, or null. */
  protected readonly songDice = computed(() => songOfRestDice(this.view()));
  protected readonly song = signal(false);

  private state() {
    return this.store.state()!;
  }

  protected onDice(event: Event): void {
    this.dice.set(Number((event.target as HTMLSelectElement).value));
  }

  protected async shortRest(): Promise<void> {
    const count = Math.min(this.dice(), this.view().hitDice.available);
    const sides = hitDieSides(this.view());
    const rolls = Array.from({ length: count }, () => rollDie(sides, this.random));
    const songDice = this.song() ? this.songDice() : null;
    const songOfRest = songDice
      ? rollDamage({ dice: parseDice(songDice), parts: [] }, this.random).total
      : undefined;
    const meditate = this.meditate() && !!this.meditation()?.ready;
    const result = takeShortRest(this.state(), this.view(), rolls, { meditate, songOfRest });
    const item = meditate ? this.items().find((i) => i.item.id === this.itemId()) : undefined;
    if (item && 'log' in result) {
      // The rest and the item's use go out in one batch.
      const change = meditationItemChange(item.item, entryOf(item.item, this.store.catalog()));
      if ('problem' in change) {
        this.message.set({ text: change.problem, problem: true });
        return;
      }
      const log = { ...result.log, text: `${result.log.text}; ${item.name} +1 use` };
      const problem = await this.store.commitInventory({
        commit: { update: [change], state: result.state, log },
      });
      this.message.set(problem ? { text: problem, problem: true } : { text: log.text, problem: false });
    } else {
      this.finish(result);
    }
    this.dice.set(0);
    this.meditate.set(false);
    this.itemId.set(null);
    this.song.set(false);
  }

  protected async longRest(): Promise<void> {
    const starting = symptomsDue(this.state().effects);
    const due = starting.map((d) => d.source);
    const common = starting.some((d) => d.kind === 'common');
    const ok = await this.confirm.ask({
      title: 'Take a long rest?',
      message:
        'Health, fatigue, hit dice and powers come back (magicka too, except for The Atronach). Fortify effects stay; bound spells, summons and control of creatures end.' +
        (due.length
          ? ` You feel the symptoms of ${nameList(due)} afterwards.`
          : '') +
        (common
          ? ' If someone passes a DC 15 Medicine check for a common disease during this rest, mark it as cured first.'
          : ''),
      confirmLabel: 'Long rest',
    });
    if (!ok) return;
    const roll = (dice: string) => rollDamage({ dice: parseDice(dice), parts: [] }, this.random).total;
    const problem = this.store.apply(takeLongRest(this.state(), this.view(), roll));
    if (problem) {
      this.message.set({ text: problem, problem: true });
      return;
    }
    const sick = this.view()
      .diseases.filter((d) => due.includes(d.name))
      .map((d) => `${d.name}: ${d.short}.`);
    // Enchanted items regain 1 use (2 when proficient in Enchant); a short rest gives none.
    const chargeProblem = await this.store.longRestCharges();
    this.message.set(
      chargeProblem
        ? { text: `Rested, but the item uses weren't restored: ${chargeProblem}`, problem: true }
        : { text: ['Long rest taken.', ...sick].join(' '), problem: false },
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
