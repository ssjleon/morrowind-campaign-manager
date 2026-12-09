import { Component, computed, inject, signal } from '@angular/core';
import { rollDie } from '../../../rules/dice';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { ActionResult, hitDieSides, takeLongRest, takeShortRest } from '../logic/actions';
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

  private state() {
    return this.store.state()!;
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
