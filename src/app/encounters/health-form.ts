import { Component, computed, input, signal } from '@angular/core';
import { DAMAGE_TYPES, DamageType, damageTypeLabel } from '../rules/defenses';
import { asksNormalWeapon, EnemyDefenses } from '../rules/enemy-health';

/** Damage from a hit, before the defenses. */
export interface HealthChange {
  amount: number;
  type: DamageType | null;
  /** A normal weapon (false: silver-grade or better, bound, enchanted, or a spell). */
  normalWeapon: boolean;
}

/** What the form says after a Damage or Heal; the amount is cleared when it worked. */
export interface HealthResult {
  ok: boolean;
  text: string;
}

/**
 * Damage and Heal for one creature with a stat block, used by the DM for enemies and by players
 * for their summons and companions: an amount, a damage type (its immunities, resistances and
 * weaknesses apply, through the same netDefense as characters), and for physical damage against
 * "normal weapons" defenses whether the weapon bypasses them. The result says before → after and
 * why.
 */
@Component({
  selector: 'app-health-form',
  template: `
    <form class="form" novalidate (submit)="$event.preventDefault(); submitDamage()">
      <label>
        Amount
        <input
          type="number"
          inputmode="numeric"
          min="1"
          max="10000"
          step="1"
          [id]="idPrefix() + '-amount'"
          [value]="amount()"
          (input)="amount.set($any($event.target).value)"
        />
      </label>
      <label>
        Damage type
        <select [value]="type()" (change)="type.set($any($event.target).value)">
          <option value="">Untyped</option>
          @for (t of types; track t) {
            <option [value]="t">{{ label(t) }}</option>
          }
        </select>
      </label>
      @if (asksWeapon()) {
        <label class="check">
          <input
            type="checkbox"
            [checked]="!normalWeapon()"
            (change)="normalWeapon.set(!$any($event.target).checked)"
          />
          Not a normal weapon (silver-grade or better, bound, enchanted, or a spell)
        </label>
      }
      <div class="buttons">
        <button type="submit" class="small" [disabled]="busy() || health() === 0">
          Damage<span class="visually-hidden"> {{ name() }}</span>
        </button>
        <button
          type="button"
          class="small"
          [disabled]="busy() || health() >= max()"
          (click)="submitHeal()"
        >
          Heal<span class="visually-hidden"> {{ name() }}</span>
        </button>
      </div>
      @if (defenseText(); as d) {
        <p class="note">{{ d }}</p>
      }
      <p class="result" role="status">{{ result() }}</p>
    </form>
  `,
  styleUrl: './enemy-forms.scss',
})
export class HealthForm {
  readonly name = input.required<string>();
  readonly health = input.required<number>();
  readonly max = input.required<number>();
  /** Null while the stat block isn't loaded. */
  readonly defenses = input.required<EnemyDefenses | null>();
  readonly busy = input(false);
  /** Unique per place it is shown (row or stat block). */
  readonly idPrefix = input('health');
  readonly damage = input.required<(change: HealthChange) => Promise<HealthResult>>();
  readonly heal = input.required<(amount: number) => Promise<HealthResult>>();

  protected readonly types = DAMAGE_TYPES;
  protected readonly label = damageTypeLabel;
  protected readonly amount = signal('');
  protected readonly type = signal<DamageType | ''>('');
  protected readonly normalWeapon = signal(true);
  protected readonly result = signal('');

  protected readonly asksWeapon = computed(() => {
    const d = this.defenses();
    return !!d && asksNormalWeapon(d, this.type() || null);
  });

  /** "Immune: frost, poison · Resists: physical (normal weapons)". */
  protected readonly defenseText = computed(() => {
    const d = this.defenses()?.damage ?? [];
    const of = (kind: string) =>
      d
        .filter((x) => x.defense === kind)
        .map((x) => `${x.to}${x.normalWeaponsOnly ? ' (normal weapons)' : ''}`)
        .join(', ');
    return [
      ['Immune', of('immunity')],
      ['Resists', of('resistance')],
      ['Weak to', of('weakness')],
    ]
      .filter(([, list]) => list)
      .map(([label, list]) => `${label}: ${list}`)
      .join(' · ');
  });

  private value(): number | null {
    const n = Number(this.amount());
    if (this.amount().trim() === '' || !Number.isInteger(n) || n < 1 || n > 10000) {
      this.result.set('Enter a whole number from 1 to 10000.');
      return null;
    }
    return n;
  }

  protected async submitDamage(): Promise<void> {
    const amount = this.value();
    if (amount === null) return;
    const type = this.type() || null;
    this.done(await this.damage()({ amount, type, normalWeapon: this.normalWeapon() }));
  }

  protected async submitHeal(): Promise<void> {
    const amount = this.value();
    if (amount === null) return;
    this.done(await this.heal()(amount));
  }

  private done({ ok, text }: HealthResult): void {
    this.result.set(text);
    if (ok) this.amount.set('');
  }
}
