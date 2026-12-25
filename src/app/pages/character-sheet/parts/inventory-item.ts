import { Component, computed, inject, input, signal } from '@angular/core';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { ItemDetails } from '../../../items/item-details';
import { isQuestItem } from '../../../rules/custom-items';
import { ItemUses } from '../../../rules/enchantment';
import { itemSaveDC } from '../../../rules/overcharge';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { InventoryActions } from '../inventory-actions';
import { magickaToFill } from '../logic/armory-actions';
import { InventoryRow } from '../logic/items';
import { RollOutcome } from '../roller';
import { thiefJob } from '../../../rules/thieves-tools';
import { SheetStore } from '../sheet-store';
import { DurabilityBar } from './durability-bar';
import { IngredientEffects } from './ingredient-effects';
import { QuantityDialogService, QuantityRequest } from './quantity-dialog';
import { RollButton } from './roll-button';
import { RollResultDialogService } from './roll-result-dialog';
import { ScrollDetails } from './scroll-details';

const KIND_LABEL: Record<string, string> = {
  strikes: 'Strikes',
  used: 'Used',
  constant: 'Constant',
  special: 'Note',
};

let nextId = 0;

/**
 * One inventory line with what can be done to it: equip, use (potions, poisons,
 * ingredients), read (scrolls), spend an enchantment use, fill or use a soul gem, sell, drop.
 * Drink, Eat, Sell and Drop ask how many when the row is a stack.
 * Equipped enchanted items show their enchantment and uses; the player applies the
 * effects themselves (e.g. with Fortify or Restore).
 */
@Component({
  selector: 'app-inventory-item',
  imports: [DurabilityBar, InfoTip, ItemDetails, RollButton, IngredientEffects, ScrollDetails],
  template: `
    <div class="main">
      <span class="name">
        {{ row().name }}
        @if (row().quantity > 1) {
          <span class="muted">× {{ row().quantity }}</span>
        }
        @if (row().shot; as n) {
          <span class="tag">{{ row().quantity ? '' : 'None left · ' }}{{ n }} to pick up</span>
        }
        @if (row().equipped) {
          <span class="tag">Equipped</span>
        }
        @if (setAside()) {
          <span class="tag">Set aside</span>
        }
        @if (row().custom) {
          <span class="tag">Custom</span>
        }
        @if (row().durability?.broken) {
          <span class="tag broken">Broken</span>
        }
        @if (row().soul !== null) {
          <span class="tag">Soul {{ row().soul }}</span>
        }
      </span>
      @if (row().baseName; as base) {
        <span class="muted base">{{ base }}</span>
      }
      <span class="muted"
        >{{ row().detail }}{{ row().detail ? ' · ' : '' }}{{ row().weight }} lb</span
      >
      @if (row().entry?.ingredientEffects) {
        <app-ingredient-effects [known]="store.knownEffectsOf(row().entry!)" />
      }
      @if (row().entry?.potion?.effects?.length && row().docs[0].brew) {
        <p class="enchant">{{ row().entry?.description }}</p>
      }
      @if (row().entry?.scroll) {
        <app-scroll-details [entry]="row().entry!" />
      }
      @if (row().durability; as d) {
        <app-durability-bar [durability]="d" />
      }
      @if (row().toolUses; as u) {
        <span class="muted"
          >{{ u.left }} of {{ u.max }} uses left{{
            row().quantity > 1 ? ' on the one in use' : ''
          }}</span
        >
      }
      @if (row().unusable; as reason) {
        <p class="unusable">{{ row().equipped ? 'Not in use' : 'Carry only' }}: {{ reason }}</p>
      }
      @if (setAside(); as spell) {
        <p class="enchant">Not in use: set aside by {{ spell }}. It is back when the spell ends.</p>
      }
      @if (row().equipped && enchantment(); as e) {
        <p class="enchant">
          <span class="kind">{{ kindLabel(e.kind) }}:</span> {{ e.text }}
          @if (saveDC(); as dc) {
            <app-info-tip [label]="'Save DC ' + dc.value" [text]="dc.text" />
          }
          @if (row().uses; as u) {
            <span class="uses">{{ usesText(u) }}</span>
          }
        </p>
      }
      @if (custom(); as c) {
        <details class="enchant">
          <summary>{{ readable() ? 'Read' : 'Details' }}</summary>
          @if (row().entry; as e) {
            <app-item-details
              [entry]="e"
              [custom]="c"
              [known]="e.ingredientEffects ? store.knownEffectsOf(e) : null"
              [spells]="store.data()?.spells?.spells ?? []"
              [showPrice]="true"
            />
          }
        </details>
      }
    </div>
    @if (store.readOnly()) {
      <!-- The DM's read-only sheet: what is worn, no actions. -->
      @if (row().equipped) {
        <span class="muted">Equipped</span>
      }
    } @else {
      <div class="buttons">
        @if (row().equippable) {
          <button
            type="button"
            class="small"
            [class.blocked]="broken()"
            [attr.aria-disabled]="broken() ? 'true' : null"
            [attr.title]="broken() ? 'Broken: repair it first' : null"
            [disabled]="busy()"
            (click)="toggleEquip()"
          >
            {{ row().equipped ? 'Unequip' : 'Equip'
            }}<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
        @if (row().equipped && row().uses && !setAside() && !row().unusable) {
          @if (isUsed()) {
            <app-roll-button
              variant="action"
              text="Use charge"
              [label]="'Use charge of ' + row().name"
              [run]="useEnchantment"
            />
          } @else {
            <button type="button" class="small" [disabled]="busy()" (click)="run(useCharge)">
              Use charge<span class="visually-hidden"> of {{ row().name }}</span>
            </button>
          }
          @if (canOvercharge()) {
            <button
              type="button"
              class="small"
              [attr.aria-expanded]="overchargeOpen()"
              [attr.aria-controls]="overchargeId"
              (click)="overchargeOpen.set(!overchargeOpen())"
            >
              Overcharge…<span class="visually-hidden"> {{ row().name }}</span>
            </button>
            @if (overchargeOpen()) {
              <span
                class="overcharge"
                role="group"
                [id]="overchargeId"
                [attr.aria-label]="'Overcharge ' + row().name + ': one extra use'"
              >
                <span class="muted">+1 use:</span>
                <app-roll-button
                  variant="action"
                  text="Roll dice twice"
                  [label]="'Overcharge ' + row().name + ': roll dice twice'"
                  [run]="overchargeDice"
                />
                <app-roll-button
                  variant="action"
                  text="DC +2"
                  [label]="'Overcharge ' + row().name + ': DC +2'"
                  [run]="overchargeDC"
                />
                <button type="button" class="small" (click)="overchargeOpen.set(false)">
                  Cancel<span class="visually-hidden"> overcharge</span>
                </button>
              </span>
            }
          }
        }
        @if (magickaFill() > 0 && !magickaOpen()) {
          <button type="button" class="small" [disabled]="busy()" (click)="openMagicka()">
            Recharge with magicka<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
        @if (canDrink()) {
          <app-roll-button
            variant="action"
            text="Drink"
            [resultInDialog]="true"
            [label]="'Drink ' + row().name"
            [run]="drink"
          />
        }
        @if (canApply()) {
          <app-roll-button
            variant="action"
            text="Apply"
            [resultInDialog]="true"
            [label]="'Apply ' + row().name + ' to a weapon'"
            [blocked]="applyBlocked()"
            [run]="coat"
          />
        }
        @if (row().entry?.ingredientEffects) {
          <app-roll-button
            variant="action"
            text="Eat"
            [resultInDialog]="true"
            [label]="'Eat ' + row().name"
            [run]="eat"
          />
        }
        @if (row().docs[0].brew) {
          <button type="button" class="small" [disabled]="busy()" (click)="startRename()">
            Rename<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
        @if (row().entry?.scroll) {
          <button
            #readButton
            type="button"
            class="button"
            [disabled]="reading()"
            (click)="read(readButton)"
          >
            Read<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
        @if (row().entry?.soulCapacity) {
          @if (row().soul === null) {
            <button type="button" class="small" [disabled]="busy()" (click)="filling.set(true)">
              Fill<span class="visually-hidden"> {{ row().name }}</span>
            </button>
          } @else {
            <app-roll-button
              variant="action"
              text="Recharge"
              [resultInDialog]="true"
              [label]="'Recharge with ' + row().name"
              [run]="recharge"
            />
            <app-roll-button
              variant="action"
              text="Enchant…"
              [resultInDialog]="true"
              [label]="'Enchant an item or write a scroll with ' + row().name"
              [run]="enchant"
            />
          }
        }
        @if (thiefText(); as text) {
          <button
            #thiefButton
            type="button"
            class="small"
            [disabled]="busy()"
            (click)="useThiefTool(thiefButton)"
          >
            {{ text }}<span class="visually-hidden"> with {{ row().name }}</span>
          </button>
        }
        @if (damaged() || row().entry?.repairTool) {
          <button
            #repairButton
            type="button"
            class="small"
            [class.blocked]="!!repairBlocked()"
            [attr.aria-disabled]="repairBlocked() ? 'true' : null"
            [attr.title]="repairBlocked()"
            [disabled]="busy()"
            (click)="repair(repairButton)"
          >
            Repair…<span class="visually-hidden">
              {{ damaged() ? row().name : 'with ' + row().name }}</span
            >
          </button>
        }
        @if (smithCost(); as cost) {
          <button
            type="button"
            class="small"
            [class.blocked]="!!smithBlocked()"
            [attr.aria-disabled]="smithBlocked() ? 'true' : null"
            [attr.title]="smithBlocked()"
            [disabled]="busy()"
            (click)="paySmith()"
          >
            Smith ({{ cost }} gold)<span class="visually-hidden"> repairs {{ row().name }}</span>
          </button>
        }
        @if (row().durability && !broken()) {
          <button type="button" class="small" [disabled]="busy()" (click)="damage()">
            Damage…<span class="visually-hidden"> {{ row().name }}'s durability</span>
          </button>
        }
        @if (row().shot) {
          <button type="button" class="small" [disabled]="busy()" (click)="run(pickUp)">
            Pick up…<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
        @if (row().quantity) {
          <button
            type="button"
            class="small"
            [class.blocked]="!!sellBlocked()"
            [attr.aria-disabled]="sellBlocked() ? 'true' : null"
            [attr.title]="sellBlocked()"
            [disabled]="busy()"
            (click)="sell()"
          >
            Sell<span class="visually-hidden"> {{ row().name }}</span>
          </button>
          <button type="button" class="small" [disabled]="busy()" (click)="drop()">
            Drop<span class="visually-hidden"> {{ row().name }}</span>
          </button>
        }
      </div>
    }
    @if (filling()) {
      <form class="fill" (submit)="$event.preventDefault(); fill()">
        <label [for]="soulId">Soul value (1-{{ row().entry?.soulCapacity }})</label>
        <input
          [id]="soulId"
          type="number"
          inputmode="numeric"
          min="1"
          [max]="row().entry?.soulCapacity ?? 600"
          [value]="soulText()"
          (input)="soulText.set($any($event.target).value)"
        />
        <button type="submit" class="small" [disabled]="busy()">Trap soul</button>
        <button type="button" class="small" (click)="filling.set(false)">Cancel</button>
      </form>
    }
    @if (magickaOpen()) {
      <form class="fill" (submit)="$event.preventDefault(); rechargeMagicka()">
        <label [for]="magickaId">Magicka (3 charge each, up to {{ magickaFill() }})</label>
        <input
          [id]="magickaId"
          type="number"
          inputmode="numeric"
          min="1"
          [max]="magickaFill()"
          [value]="magickaText()"
          (input)="magickaText.set($any($event.target).value)"
        />
        <button type="submit" class="small" [disabled]="busy()">Recharge</button>
        <button type="button" class="small" (click)="magickaOpen.set(false)">Cancel</button>
      </form>
    }
    @if (renaming()) {
      <form class="fill" (submit)="$event.preventDefault(); rename()">
        <label [for]="nameId">New name (1-40 characters)</label>
        <input
          [id]="nameId"
          type="text"
          maxlength="40"
          [value]="nameText()"
          (input)="nameText.set($any($event.target).value)"
        />
        <button type="submit" class="small" [disabled]="busy()">Save name</button>
        <button type="button" class="small" (click)="renaming.set(false)">Cancel</button>
      </form>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    :host {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: $space-2;
      padding: $space-2 0;
    }
    .main {
      display: grid;
      gap: 0.125rem;
      flex: 1 1 14rem;
    }
    .muted {
      @include muted-small;
    }
    .tag {
      margin-left: $space-1;
      padding: 0 $space-1;
      border: 1px solid $color-brass;
      border-radius: $radius;
      font-size: $font-size-small;
    }
    .broken {
      border-color: $color-error-border;
      color: $color-error-text;
    }
    .unusable {
      margin: 0;
      font-size: $font-size-small;
      color: $color-error-text;
    }
    .enchant {
      margin: 0;
      font-size: $font-size-small;
    }
    .kind {
      color: $color-heading;
    }
    .uses {
      margin-left: $space-1;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .buttons,
    .fill,
    .overcharge {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
    .fill {
      flex-basis: 100%;
    }
    .fill input[type='number'] {
      width: 5rem;
      min-height: $touch-target-compact;
    }
    .small {
      @include small-button;
    }
    .blocked {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .field-error {
      flex-basis: 100%;
      margin: 0;
    }
  `,
})
export class InventoryItemRow {
  readonly row = input.required<InventoryRow>();

  protected readonly store = inject(SheetStore);
  private readonly actions = inject(InventoryActions);
  private readonly confirm = inject(ConfirmService);
  private readonly quantity = inject(QuantityDialogService);
  private readonly resultDialog = inject(RollResultDialogService);

  protected readonly busy = signal(false);
  /** Why the last action was refused, until anything on the sheet changes: then it may be over. */
  protected readonly problem = computed(() => {
    const r = this.refused();
    return r && r.view === this.store.view() ? r.text : null;
  });
  private readonly refused = signal<{ text: string; view: unknown } | null>(null);
  protected readonly filling = signal(false);
  protected readonly soulText = signal('');
  protected readonly soulId = `soul-${nextId++}`;
  protected readonly nameId = `brew-name-${nextId++}`;
  protected readonly renaming = signal(false);
  protected readonly nameText = signal('');

  /** The DM's custom item behind this row: its details, and a quest item's text to read. */
  protected readonly custom = computed(() => this.row().docs[0].custom ?? null);
  protected readonly readable = computed(() => {
    const c = this.custom();
    return c?.category === 'other' && !!c.stats.text;
  });

  /** The bound spell that replaces this equipped item for now, or null. */
  protected readonly setAside = computed(
    () => this.store.view()?.setAside[this.row().docs[0].id] ?? null,
  );
  protected readonly enchantment = computed(() => this.row().entry?.enchantment ?? null);
  /** The DC its enchantment's save is made against, and where it comes from. */
  protected readonly saveDC = computed(() =>
    itemSaveDC(this.enchantment(), !!this.row().docs[0].customEnchantment),
  );
  /** Potions are drunk (poisons go on a blade instead). */
  protected readonly canDrink = computed(() => this.row().entry?.category === 'potion');
  /** Poisons coat a blade; a potion with harmful side effects shows Apply, disabled. */
  protected readonly canApply = computed(() => {
    const entry = this.row().entry;
    return (
      entry?.category === 'poison' ||
      (entry?.category === 'potion' && !!entry.potion?.effects.some((e) => e.harmful))
    );
  });
  protected readonly applyBlocked = computed(() => this.actions.coatBlocked(this.row()));

  /** "Charge 280/400 · 7 of 10 uses", or "Uses 2/3" for a counted enchantment. */
  protected usesText(u: ItemUses): string {
    return u.kind === 'charge'
      ? `Charge ${u.charge}/${u.full} · ${u.left} of ${u.max} uses`
      : `Uses ${u.left}/${u.max}`;
  }

  protected kindLabel(kind: string): string {
    return KIND_LABEL[kind] ?? kind;
  }

  protected readonly useCharge = () => this.actions.useCharge(this.row());
  /** A Used enchantment: Use charge rolls its dice (or offers its spell attack). */
  protected readonly isUsed = computed(() => this.row().entry?.enchantment?.kind === 'used');
  protected readonly useEnchantment = () => this.actions.useEnchantment(this.row());
  /**
   * Overcharge Item (Enchanter 11) on a Used enchantment: dice twice or DC +2. A Strikes
   * one is overcharged on its damage roll in Attacks.
   */
  protected readonly canOvercharge = computed(() => this.actions.canOvercharge() && this.isUsed());
  protected readonly overchargeOpen = signal(false);
  protected readonly overchargeId = `overcharge-${nextId++}`;
  protected readonly overchargeDice = () => this.actions.useEnchantment(this.row(), 'dice');
  protected readonly overchargeDC = () => this.actions.useEnchantment(this.row(), 'dc');

  /** Master Enchanter: the magicka that fills this item (0 = not offered). */
  protected readonly magickaFill = computed(() =>
    this.actions.canRechargeWithMagicka() ? magickaToFill(this.row().entry, this.row().docs[0]) : 0,
  );
  protected readonly magickaOpen = signal(false);
  protected readonly magickaText = signal('');
  protected readonly magickaId = `magicka-${nextId++}`;

  protected openMagicka(): void {
    this.magickaText.set(String(this.magickaFill()));
    this.magickaOpen.set(true);
  }

  protected rechargeMagicka(): Promise<void> {
    const text = String(this.magickaText()).trim();
    return this.run(async () => {
      const problem = await this.actions.rechargeWithMagicka(
        this.row(),
        text === '' ? NaN : Number(text),
      );
      if (!problem) this.magickaOpen.set(false);
      return problem;
    });
  }
  protected readonly drink = async () => {
    const row = this.row();
    const count = await this.howMany({ title: `Drink ${row.name}`, confirmLabel: 'Drink' });
    return count === null ? null : this.actions.drink(row, count);
  };
  protected readonly pickUp = () => this.actions.pickUp(this.row());
  protected readonly eat = async () => {
    const row = this.row();
    const count = await this.howMany({ title: `Eat ${row.name}`, confirmLabel: 'Eat' });
    return count === null ? null : this.actions.eat(row, count);
  };

  /** How many of the stack (null when cancelled); a single item isn't asked about. */
  private async howMany(request: Omit<QuantityRequest, 'max'>): Promise<number | null> {
    const max = this.row().quantity;
    return max > 1 ? this.quantity.pick({ ...request, max }) : 1;
  }
  protected readonly coat = () => this.actions.coat(this.row());

  /** A scroll is being read (one at a time, so a double click can't read two). */
  protected readonly reading = signal(false);

  /**
   * Reads the scroll and shows the result in a dialog over the inventory: the row may be
   * gone afterwards (the last scroll), so the result can't be a popover on this button.
   */
  protected async read(button: HTMLElement): Promise<void> {
    if (this.reading()) return;
    this.reading.set(true);
    let outcome;
    try {
      outcome = await this.actions.readScroll(this.row());
    } finally {
      // Enabled again before the dialog closes, so focus can come back to it.
      this.reading.set(false);
    }
    // Cancelled before the check: the scroll is still there.
    if (!outcome) return;
    const inventory = button.closest<HTMLElement>('app-inventory-tab');
    await this.resultDialog.show(outcome, {
      anchor: inventory,
      returnFocus: [button, inventory?.querySelector<HTMLElement>('[role="tabpanel"]')],
    });
  }

  protected readonly recharge = () => this.actions.recharge(this.row());
  protected readonly enchant = () => this.actions.enchant(this.row());

  private refuse(text: string | null): void {
    this.refused.set(text ? { text, view: this.store.view() } : null);
  }

  protected async run(action: () => Promise<string | null>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refuse(null);
    try {
      this.refuse(await action());
    } finally {
      this.busy.set(false);
    }
  }

  protected toggleEquip(): Promise<void> {
    const row = this.row();
    return this.run(() => this.store.setEquipped(row.docs[0], !row.equipped));
  }

  protected readonly broken = computed(() => this.row().durability?.broken ?? false);
  protected readonly damaged = computed(() => {
    const d = this.row().durability;
    return !!d && d.current < d.full;
  });
  protected readonly repairBlocked = computed(() => this.actions.repairBlocked());
  protected readonly smithCost = computed(() => this.actions.smithCost(this.row()));
  protected readonly smithBlocked = computed(() => this.actions.smithBlocked(this.row()));

  protected damage(): Promise<void> {
    return this.run(() => this.actions.damage(this.row()));
  }

  protected paySmith(): Promise<void> {
    return this.run(() => this.actions.paySmith(this.row()));
  }

  /** "Pick a lock…" on lockpicks, "Disarm a trap…" on probes. */
  protected readonly thiefText = computed(() => {
    const job = thiefJob(this.row().entry);
    return job && (job === 'lock' ? 'Pick a lock…' : 'Disarm a trap…');
  });

  protected useThiefTool(button: HTMLElement): Promise<void> {
    return this.showResult(button, () => this.actions.useThiefTool(this.row()));
  }

  protected async repair(button: HTMLElement): Promise<void> {
    const blocked = this.repairBlocked();
    if (blocked && !this.busy()) return this.refuse(`Can't repair: ${blocked}`);
    return this.showResult(button, () => this.actions.repair(this.row()));
  }

  /**
   * The result shows in a dialog over the inventory, like a scroll's: the button is gone
   * once the item is whole or the tool used up.
   */
  private async showResult(
    button: HTMLElement,
    action: () => Promise<RollOutcome | null>,
  ): Promise<void> {
    if (this.busy()) return;
    const inventory = button.closest<HTMLElement>('app-inventory-tab');
    this.busy.set(true);
    this.refuse(null);
    let outcome;
    try {
      outcome = await action();
    } finally {
      this.busy.set(false);
    }
    if (!outcome) return;
    await this.resultDialog.show(outcome, {
      anchor: inventory,
      returnFocus: [button, inventory?.querySelector<HTMLElement>('[role="tabpanel"]')],
    });
  }

  protected startRename(): void {
    this.nameText.set(this.row().name);
    this.renaming.set(true);
  }

  protected rename(): Promise<void> {
    return this.run(async () => {
      const problem = await this.actions.rename(this.row(), this.nameText());
      if (!problem) this.renaming.set(false);
      return problem;
    });
  }

  protected fill(): Promise<void> {
    const text = String(this.soulText()).trim();
    return this.run(async () => {
      const problem = await this.actions.fillGem(this.row(), text === '' ? NaN : Number(text));
      if (!problem) {
        this.filling.set(false);
        this.soulText.set('');
      }
      return problem;
    });
  }

  protected async drop(): Promise<void> {
    const row = this.row();
    const quest = isQuestItem(row.docs[0]);
    const message = quest
      ? 'This is a quest item. Dropped items are gone from your inventory.'
      : 'Dropped items are gone from your inventory.';
    const count =
      row.quantity > 1
        ? await this.howMany({ title: `Drop ${row.name}`, confirmLabel: 'Drop', hint: message })
        : (await this.confirm.ask({ title: `Drop ${row.name}?`, message, confirmLabel: 'Drop' }))
          ? 1
          : null;
    if (count === null) return;
    // A quest item in a stack asks as well, after how many.
    if (quest && row.quantity > 1) {
      const title = `Drop ${count}× ${row.name}?`;
      if (!(await this.confirm.ask({ title, message, confirmLabel: 'Drop' }))) return;
    }
    await this.run(() => this.actions.drop(row, count));
  }

  protected readonly sellBlocked = computed(() => this.actions.sellBlocked(this.row()));

  /** Sells some of the row for gold; a single item asks with its price. */
  protected async sell(): Promise<void> {
    const row = this.row();
    const blocked = this.sellBlocked();
    if (blocked) return this.refuse(`Can't sell it: ${blocked}`);
    const value = (count: number) => this.actions.sellValue(row, count);
    if (row.quantity === 1 && value(1) < 1) {
      return this.refuse("Can't sell it: worth less than 1 gold");
    }
    const count =
      row.quantity > 1
        ? await this.howMany({
            title: `Sell ${row.name}`,
            confirmLabel: 'Sell',
            result: (n) =>
              value(n) < 1
                ? { text: 'Worth less than 1 gold: sell more at once', problem: true }
                : { text: `You get ${value(n)} gold` },
          })
        : (await this.confirm.ask({
              title: `Sell ${row.name}?`,
              message: `You get ${value(1)} gold.`,
              confirmLabel: 'Sell',
            }))
          ? 1
          : null;
    if (count !== null) await this.run(() => this.actions.sell(row, count));
  }
}
