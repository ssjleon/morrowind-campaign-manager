import { Component, computed, inject, input } from '@angular/core';
import { HealthChange, HealthForm, HealthResult } from '../../encounters/health-form';
import { EncounterStore } from './encounter-store';

/** Damage and Heal for one enemy of the order (its row and its stat block). */
@Component({
  selector: 'app-enemy-health-form',
  imports: [HealthForm],
  template: `
    @let row = this.row();
    @if (row?.health; as h) {
      <app-health-form
        [name]="row!.name"
        [health]="h.health"
        [max]="h.maxHealth"
        [defenses]="block()?.defenses ?? null"
        [busy]="!!store.busy()"
        [idPrefix]="idPrefix()"
        [damage]="damage"
        [heal]="heal"
      />
    } @else if (row) {
      <p class="note">Health unknown: this enemy's Bestiary entry is missing.</p>
    }
  `,
  styles: `
    @use 'sheet' as *;
    :host {
      display: block;
    }
    .note {
      @include muted-small;
      margin: 0;
    }
  `,
})
export class EnemyHealthForm {
  protected readonly store = inject(EncounterStore);
  readonly rowId = input.required<string>();
  /** Unique per place it is shown (row or stat block). */
  readonly idPrefix = input('health');

  protected readonly row = computed(() => this.store.rows().find((r) => r.id === this.rowId()));
  protected readonly block = computed(() => {
    const row = this.row();
    return row ? this.store.blockOf(row) : null;
  });

  protected readonly damage = async (change: HealthChange): Promise<HealthResult> =>
    this.said(await this.store.damage(this.rowId(), change));

  protected readonly heal = async (amount: number): Promise<HealthResult> =>
    this.said(await this.store.heal(this.rowId(), amount));

  private said(ok: boolean): HealthResult {
    return { ok, text: (ok ? this.store.status() : this.store.error()) ?? '' };
  }
}
