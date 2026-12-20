import { Component, computed, inject, input, signal } from '@angular/core';
import { asksNormalWeapon } from '../../rules/enemy-health';
import { DAMAGE_TYPES, DamageType, damageTypeLabel } from '../../rules/defenses';
import { EncounterStore } from './encounter-store';

/**
 * Damage and Heal for one enemy (its order row and its stat block): an amount, a damage type
 * (the enemy's immunities, resistances and weaknesses apply, through the same netDefense as
 * characters), and for physical damage against "normal weapons" defenses whether the weapon
 * bypasses them. The result says before → after and why. Health stays between 0 and max.
 */
@Component({
  selector: 'app-enemy-health-form',
  template: `
    @let row = this.row();
    @if (row?.health; as h) {
      <form class="form" novalidate (submit)="$event.preventDefault(); damage()">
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
          <button type="submit" class="small" [disabled]="!!store.busy() || h.health === 0">
            Damage<span class="visually-hidden"> {{ row!.name }}</span>
          </button>
          <button
            type="button"
            class="small"
            [disabled]="!!store.busy() || h.health >= h.maxHealth"
            (click)="heal()"
          >
            Heal<span class="visually-hidden"> {{ row!.name }}</span>
          </button>
        </div>
        @if (defenses(); as d) {
          <p class="note">{{ d }}</p>
        }
        <p class="result" role="status">{{ result() }}</p>
      </form>
    } @else if (row) {
      <p class="note">Health unknown: this enemy's Bestiary entry is missing.</p>
    }
  `,
  styleUrl: './enemy-forms.scss',
})
export class EnemyHealthForm {
  protected readonly store = inject(EncounterStore);
  readonly rowId = input.required<string>();
  /** Unique per place it is shown (row or stat block). */
  readonly idPrefix = input('health');

  protected readonly types = DAMAGE_TYPES;
  protected readonly label = damageTypeLabel;
  protected readonly amount = signal('');
  protected readonly type = signal<DamageType | ''>('');
  protected readonly normalWeapon = signal(true);
  protected readonly result = signal('');

  protected readonly row = computed(() => this.store.rows().find((r) => r.id === this.rowId()));
  private readonly block = computed(() => {
    const row = this.row();
    return row ? this.store.blockOf(row) : null;
  });

  protected readonly asksWeapon = computed(() => {
    const b = this.block();
    return !!b && asksNormalWeapon(b.defenses, this.type() || null);
  });

  /** "Immune: frost, poison · Resists: physical (normal weapons)". */
  protected readonly defenses = computed(() => {
    const d = this.block()?.defenses.damage ?? [];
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

  protected async damage(): Promise<void> {
    const amount = this.value();
    if (amount === null) return;
    const ok = await this.store.damage(this.rowId(), {
      amount,
      type: this.type() || null,
      normalWeapon: this.normalWeapon(),
    });
    this.done(ok);
  }

  protected async heal(): Promise<void> {
    const amount = this.value();
    if (amount === null) return;
    this.done(await this.store.heal(this.rowId(), amount));
  }

  private done(ok: boolean): void {
    this.result.set((ok ? this.store.status() : this.store.error()) ?? '');
    if (ok) this.amount.set('');
  }
}
