import { Component, computed, inject, input, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { EMULATOR_HOST, FIRESTORE_EMULATOR_PORT } from '../core/emulator-hosts';
import { InventoryItem } from '../models';
import { SheetStore } from '../pages/character-sheet/sheet-store';

interface Choice {
  group: string;
  label: string;
  item: InventoryItem;
  stacks: boolean;
}

/** A value in the Firestore REST format ({ stringValue: 'x' }, { integerValue: '2' } ...). */
function restValue(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  return { nullValue: null };
}

/**
 * DEV ONLY. Adds an item to the character's inventory in the Firestore emulator. Players
 * can't create inventory items (only the DM will), so this writes through the emulator's
 * REST API with `Authorization: Bearer owner`, which skips the security rules. It only
 * works against the emulator, never the live database, and production builds don't
 * contain it (see dev-tools.prod.ts).
 */
@Component({
  selector: 'app-dev-item-picker',
  template: `
    <section class="dev" aria-labelledby="dev-heading">
      <h3 id="dev-heading">Dev only: test items</h3>
      @if (!emulator) {
        <p>
          Run <code>firebase emulators:start</code> and <code>npm run start:emulator</code> to add
          test items.
        </p>
      } @else {
        <div class="row">
          <label for="dev-item">Item</label>
          <select id="dev-item" [value]="index()" (change)="index.set(+$any($event.target).value)">
            @for (group of groups(); track group) {
              <optgroup [label]="group">
                @for (c of choices(); track $index) {
                  @if (c.group === group) {
                    <option [value]="$index">{{ c.label }}</option>
                  }
                }
              </optgroup>
            }
          </select>
          @if (choices()[index()]?.stacks) {
            <label for="dev-qty">Quantity</label>
            <input
              id="dev-qty"
              type="number"
              min="1"
              [value]="quantity()"
              (input)="quantity.set(+$any($event.target).value)"
            />
          }
          <button type="button" class="button" [disabled]="busy()" (click)="add()">
            Add test item
          </button>
        </div>
        @if (message()) {
          <p role="status">{{ message() }}</p>
        }
      }
    </section>
  `,
  styles: `
    @use 'tokens' as *;
    .dev {
      margin-top: $space-6;
      padding: $space-3;
      border: 1px dashed $color-brass;
    }
    h3 {
      margin: 0 0 $space-2;
      font-size: $font-size-base;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
    select {
      max-width: 100%;
    }
    input {
      width: 4rem;
    }
  `,
})
export class DevItemPicker {
  private readonly store = inject(SheetStore);
  readonly characterId = input.required<string>();

  protected readonly emulator = environment.useEmulators;
  protected readonly index = signal(0);
  protected readonly quantity = signal(1);
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);

  protected readonly choices = computed((): Choice[] => {
    const data = this.store.data();
    if (!data) return [];
    return [
      ...data.weapons.weapons.map((w) => ({
        group: 'Weapons',
        label: w.name,
        item: { kind: 'weapon' as const, weaponId: w.id, quantity: 1, equipped: false },
        stacks: true,
      })),
      ...data.armor.armorSets.flatMap((set) =>
        set.pieces.map((p) => ({
          group: `Armor: ${set.name}`,
          label: p.name,
          item: { kind: 'armor' as const, armorSetId: set.id, slot: p.slot, equipped: false },
          stacks: false,
        })),
      ),
      ...data.armor.shields.map((s) => ({
        group: 'Shields',
        label: s.name,
        item: { kind: 'shield' as const, shieldId: s.id, equipped: false },
        stacks: false,
      })),
      ...data.weapons.ammunition.map((a) => ({
        group: 'Ammunition',
        label: a.name,
        item: { kind: 'ammunition' as const, ammunitionId: a.id, quantity: 20 },
        stacks: true,
      })),
      {
        group: 'Other',
        label: 'Test potion',
        item: { kind: 'misc' as const, name: 'Test potion', weight: 0.5, quantity: 1 },
        stacks: true,
      },
    ];
  });

  protected readonly groups = computed(() => [...new Set(this.choices().map((c) => c.group))]);

  protected async add(): Promise<void> {
    const choice = this.choices()[this.index()];
    if (!choice) return;
    const item: Record<string, unknown> = { ...choice.item };
    if (choice.stacks) item['quantity'] = Math.max(1, Math.floor(this.quantity()) || 1);
    const fields = Object.fromEntries(Object.entries(item).map(([k, v]) => [k, restValue(v)]));
    const project = environment.firebaseConfig.projectId;
    const url =
      `http://${EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${project}` +
      `/databases/(default)/documents/characters/${this.characterId()}/inventory`;
    this.busy.set(true);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      this.message.set(
        response.ok ? `Added ${choice.label}.` : `The emulator said ${response.status}.`,
      );
    } catch {
      this.message.set("Couldn't reach the Firestore emulator. Is it running?");
    } finally {
      this.busy.set(false);
    }
  }
}
