import { Component, input, output } from '@angular/core';
import { CustomEnchantmentKind, EnchantedSpell, Spell } from '../models';
import { DiceExpression, parseDice } from '../rules/dice-expression';
import { diceText, dieSizesUpTo, scaleBounds } from '../rules/enchanting';

/** One dice field: how many dice and which die. */
interface DiceField {
  full: DiceExpression;
  chosen: DiceExpression;
}

function asDice(value: string | number | null): DiceExpression | null {
  if (typeof value !== 'string') return null;
  try {
    return parseDice(value);
  } catch {
    return null;
  }
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * A bound spell's strength and duration, scaled down only (rules/enchanting.ts): the player's
 * Enchant dialog and the DM's custom item form.
 */
@Component({
  selector: 'app-spell-scale',
  template: `
    @let bounds = boundsOf(spell());
    @if (bounds.magnitude?.kind === 'dice') {
      @let m = diceField(choice().magnitude, bounds.magnitude!.full);
      <div class="row">
        <label class="field"
          >Dice
          <select
            [value]="m.chosen.count"
            (change)="setDice('magnitude', m, +$any($event.target).value, m.chosen.sides)"
          >
            @for (n of countsUpTo(m.full.count); track n) {
              <option [value]="n">{{ n }}</option>
            }
          </select>
        </label>
        <label class="field"
          >Die
          <select
            [value]="m.chosen.sides"
            (change)="setDice('magnitude', m, m.chosen.count, +$any($event.target).value)"
          >
            @for (d of sizesUpTo(m.full.sides); track d) {
              <option [value]="d">d{{ d }}</option>
            }
          </select>
        </label>
        <span class="muted">up to {{ dice(m.full) }}</span>
      </div>
    } @else if (bounds.magnitude?.kind === 'amount') {
      <label class="field"
        >Strength (1 to {{ $any(bounds.magnitude).full }})
        <input
          type="number"
          min="1"
          [max]="$any(bounds.magnitude).full"
          [value]="choice().magnitude"
          (input)="setNumber('magnitude', $any($event.target).value)"
        />
      </label>
    } @else {
      <p class="muted">Nothing to scale: the spell works as written.</p>
    }
    @if (kind() === 'constant') {
      <p class="muted">Constant: always on while worn.</p>
    } @else if (bounds.duration?.kind === 'dice') {
      @let d = diceField(choice().duration, bounds.duration!.full);
      <div class="row">
        <label class="field"
          >Duration dice
          <select
            [value]="d.chosen.count"
            (change)="setDice('duration', d, +$any($event.target).value, d.chosen.sides)"
          >
            @for (n of countsUpTo(d.full.count); track n) {
              <option [value]="n">{{ n }}</option>
            }
          </select>
        </label>
        <label class="field"
          >Die
          <select
            [value]="d.chosen.sides"
            (change)="setDice('duration', d, d.chosen.count, +$any($event.target).value)"
          >
            @for (s of sizesUpTo(d.full.sides); track s) {
              <option [value]="s">d{{ s }}</option>
            }
          </select>
        </label>
        <span class="muted">rounds, up to {{ dice(d.full) }}</span>
      </div>
    } @else if (bounds.duration?.kind === 'rounds') {
      <label class="field"
        >Rounds (1 to {{ $any(bounds.duration).full }})
        <input
          type="number"
          min="1"
          [max]="$any(bounds.duration).full"
          [value]="choice().duration"
          (input)="setNumber('duration', $any($event.target).value)"
        />
      </label>
    }
  `,
  styles: `
    @use 'tokens' as *;
    .muted {
      color: $color-text-muted;
      font-size: $font-size-small;
    }
    .field {
      display: grid;
      gap: 0.125rem;
      margin-bottom: $space-2;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-end;
    }
  `,
})
export class SpellScale {
  readonly spell = input.required<Spell>();
  readonly choice = input.required<EnchantedSpell>();
  readonly kind = input.required<CustomEnchantmentKind>();
  readonly choiceChange = output<EnchantedSpell>();

  protected readonly dice = diceText;
  protected readonly boundsOf = scaleBounds;
  protected readonly sizesUpTo = dieSizesUpTo;
  protected readonly countsUpTo = range;

  protected diceField(value: string | number | null, full: DiceExpression): DiceField {
    return { full, chosen: asDice(value) ?? full };
  }

  protected setDice(
    part: 'magnitude' | 'duration',
    field: DiceField,
    count: number,
    sides: number,
  ): void {
    const text = diceText({ count, sides, modifier: field.full.modifier });
    this.choiceChange.emit({ ...this.choice(), [part]: text });
  }

  protected setNumber(part: 'magnitude' | 'duration', text: string): void {
    const value = Number(text);
    this.choiceChange.emit({ ...this.choice(), [part]: Number.isFinite(value) ? value : 0 });
  }
}
