import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { rollDie } from '../../../rules/dice';
import { damageDurability, DISINTEGRATE, EATER_DAMAGE } from '../../../rules/durability';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { MAX_DURABILITY_DAMAGE } from '../logic/durability-actions';

export interface DamageDialogData {
  name: string;
  current: number;
  full: number;
  /** The spell that eats this item: "Armor Eater" or "Weapon Eater". */
  eater: string;
  equipped: boolean;
  /** Stronghold Smith, when it protects this item now. */
  floor: { value: number; label: string } | null;
}

export interface DurabilityDamage {
  amount: number;
  /** What did it, for the journal; null when the amount was typed. */
  source: string | null;
}

/**
 * How much durability an effect takes off an item: a typed amount, or a shortcut for Armor
 * Eater / Weapon Eater (100) and Disintegrate (2d10 × 10, rolled here). Shows what is left
 * before anything is changed.
 */
@Component({
  selector: 'app-damage-dialog',
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); confirm()">
      <h2 id="damage-title">Damage {{ data.name }}</h2>
      <p class="hint">
        Durability {{ data.current }} / {{ data.full }}. Only effects that eat gear lower it, never
        normal hits.
      </p>
      <div class="row">
        <button type="button" class="button" (click)="eater()">
          {{ data.eater }} ({{ eaterDamage }})
        </button>
        <button type="button" class="button" (click)="disintegrate()">
          Disintegrate: roll 2d10 × 10
        </button>
      </div>
      <label for="damage-amount">Durability lost</label>
      <input
        id="damage-amount"
        type="number"
        inputmode="numeric"
        min="1"
        step="1"
        [max]="max"
        [value]="text()"
        aria-describedby="damage-status"
        (input)="type($any($event.target).value)"
      />
      <p id="damage-status" class="status" role="status">
        @if (source(); as s) {
          {{ s }}.
        }
        {{ status() }}
      </p>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary" [disabled]="!valid()">Damage</button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(26rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
      overflow-wrap: anywhere;
    }
    .hint {
      color: $color-text-muted;
    }
    .row,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
    }
    .row {
      margin-bottom: $space-4;
    }
    input {
      width: 7rem;
    }
    .status {
      min-height: 3em;
      margin: $space-2 0 $space-4;
    }
    .actions {
      justify-content: flex-end;
    }
  `,
})
export class DamageDialog {
  protected readonly data = inject<DamageDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<DurabilityDamage | null>>(DialogRef);
  private readonly random = inject(DICE_RANDOM);

  protected readonly eaterDamage = EATER_DAMAGE;
  protected readonly max = MAX_DURABILITY_DAMAGE;
  protected readonly text = signal('');
  protected readonly source = signal<string | null>(null);

  private readonly amount = computed(() => {
    const text = String(this.text()).trim();
    return text === '' ? NaN : Number(text);
  });
  protected readonly valid = computed(() => {
    const n = this.amount();
    return Number.isInteger(n) && n >= 1 && n <= this.max;
  });
  /** "350 / 450 left", "It breaks and is unequipped". */
  protected readonly status = computed(() => {
    if (!this.valid()) {
      return this.text() === '' ? '' : `Enter a whole number from 1 to ${this.max}`;
    }
    const { current, full, floor, equipped } = this.data;
    const left = damageDurability(current, this.amount(), floor?.value);
    if (left === 0) return `It breaks${equipped ? ' and is unequipped' : ''} until it's repaired.`;
    const held = floor && left > current - this.amount() ? ` (${floor.label})` : '';
    return `${left} / ${full} left${held}.`;
  });

  protected type(text: string): void {
    this.text.set(text);
    this.source.set(null);
  }

  protected eater(): void {
    this.text.set(String(EATER_DAMAGE));
    this.source.set(this.data.eater);
  }

  protected disintegrate(): void {
    const { count, sides, times } = DISINTEGRATE;
    const rolls = Array.from({ length: count }, () => rollDie(sides, this.random));
    this.text.set(String(rolls.reduce((sum, r) => sum + r, 0) * times));
    this.source.set(`Disintegrate: (${rolls.join(' + ')}) × ${times}`);
  }

  protected confirm(): void {
    if (this.valid()) this.ref.close({ amount: this.amount(), source: this.source() });
  }
}

/** Opens the dialog (focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class DamageDialogService {
  private readonly dialog = inject(Dialog);

  async pick(data: DamageDialogData): Promise<DurabilityDamage | null> {
    const ref = this.dialog.open<DurabilityDamage | null>(DamageDialog, {
      data,
      ariaLabelledBy: 'damage-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#damage-amount',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
