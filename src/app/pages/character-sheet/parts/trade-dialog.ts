import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injectable,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import {
  canSplit,
  isOpen,
  itemsText,
  picksFrom,
  picksProblem,
  tradeItemText,
  TradePick,
  tradeProblem,
} from '../../../campaigns/trades';
import { ItemDataService } from '../../../items/item-data.service';
import { ItemDetails } from '../../../items/item-details';
import { InventoryItem, Trade, TRADE_ITEMS_MAX, TradeItem, WithId } from '../../../models';
import { KnownEffect } from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import { withCustomEntries } from '../../../rules/custom-items';
import { entryOf } from '../../../rules/equipment';
import { fold } from '../../../rules/fold';
import { toInventoryItem } from '../../../services/character-backend';
import { CharacterTrades } from '../character-trades';
import { inventoryRows } from '../logic/items';
import { SheetStore } from '../sheet-store';

export interface TradeDialogData {
  trades: CharacterTrades;
  store: SheetStore;
}

/** One inventory row in the picker. */
interface PickRow {
  key: string;
  name: string;
  text: string;
  /** Why none of it can be offered. */
  problem: string | null;
  docs: WithId<InventoryItem>[];
  max: number;
  /** A stack that is only traded whole. */
  whole: boolean;
}

/**
 * Trades with the other players of the campaign: what they offer (every detail of the items),
 * the answers, and the picker for the player's own items. Nobody sees another inventory, only
 * what is in a trade.
 */
@Component({
  selector: 'app-trade-dialog',
  imports: [ItemDetails, NgTemplateOutlet],
  template: `
    @let t = data.trades;
    <div class="dialog">
      <h2 id="trade-title" #title tabindex="-1">{{ heading() }}</h2>

      <ng-template #itemList let-items>
        <ul class="traded">
          @for (i of items; track i.id) {
            <li>
              @if (i.entry; as e) {
                <details>
                  <summary>{{ i.text }}</summary>
                  <app-item-details
                    [entry]="e"
                    [custom]="i.item.custom ?? null"
                    [known]="e.ingredientEffects ? known(e) : null"
                    [spells]="itemData.data()?.spells ?? []"
                    [showPrice]="true"
                  />
                </details>
              } @else {
                {{ i.text }}
              }
              @if (i.changed) {
                <p class="problems">Sold, used, equipped or changed since you offered it.</p>
              }
            </li>
          } @empty {
            <li>Nothing</li>
          }
        </ul>
      </ng-template>

      @if (picking(); as p) {
        <p class="hint">
          Up to {{ limit }} items per side. A stack counts as one, however many you give of it, but
          pieces you got at different times are separate stacks. Nothing leaves your inventory until
          the trade is completed.
        </p>
        <form novalidate (submit)="$event.preventDefault(); send()">
          @if (p === 'new') {
            <label for="trade-partner">Trade with</label>
            <select id="trade-partner" (change)="partnerId.set($any($event.target).value)">
              @if (!partner()) {
                <option value="" selected>Pick a player</option>
              }
              @for (o of freePartners(); track o.uid) {
                <option [value]="o.uid" [selected]="o.uid === partnerId()">{{ o.label }}</option>
              }
            </select>
          }
          <label for="trade-search">Find in your inventory</label>
          <input
            id="trade-search"
            type="search"
            autocomplete="off"
            [value]="search()"
            (input)="search.set($any($event.target).value)"
          />
          <ul class="picker" aria-label="Your items">
            @for (r of shownRows(); track r.key) {
              <li>
                <label class="pick">
                  <input
                    type="checkbox"
                    [checked]="chosen().has(r.key)"
                    [disabled]="!!r.problem"
                    (change)="toggle(r)"
                  />
                  <span
                    >{{ r.text }}
                    @if (r.problem) {
                      <span class="reason">{{ r.problem }}</span>
                    } @else if (r.whole) {
                      <span class="reason">Partly used or enchanted: traded whole</span>
                    }
                  </span>
                </label>
                @if (chosen().has(r.key) && r.max > 1 && !r.whole) {
                  <label class="count">
                    How many (1-{{ r.max }})<span class="visually-hidden"> of {{ r.name }}</span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="1"
                      step="1"
                      [max]="r.max"
                      [value]="chosen().get(r.key)"
                      (input)="setCount(r, $any($event.target).value)"
                    />
                  </label>
                }
              </li>
            } @empty {
              <li>{{ rows().length ? 'No item matches.' : 'Your inventory is empty.' }}</li>
            }
          </ul>
          <p class="hint" role="status">{{ pickStatus() }}</p>
          @if (t.error(); as e) {
            <p class="problems" role="alert">{{ e }}</p>
          }
          <div class="actions">
            <button type="button" class="button" [disabled]="!!t.busy()" (click)="back()">
              Back
            </button>
            <button type="submit" class="button-primary" [disabled]="!!t.busy() || !!pickProblem()">
              {{ t.busy() ? 'Saving…' : p === 'new' ? 'Offer' : 'Add to the trade' }}
            </button>
          </div>
        </form>
      } @else {
        <p class="hint">
          Offer items to another player of the campaign. They accept them as a gift, or add items in
          return for you to confirm. Everything changes hands at once, at the last answer.
        </p>
        @if (itemData.state() === 'error') {
          <p class="problems" role="alert">
            Couldn't load the items' details.
            <button type="button" class="small" (click)="itemData.load()">Retry</button>
          </p>
        }
        <ul class="items">
          @for (r of tradeRows(); track r.trade.id) {
            <li>
              <h3>Trade with {{ r.other }}</h3>
              <p class="hint">{{ r.state }}</p>
              @if (r.open) {
                <div class="sides">
                  <section>
                    <h4>You receive</h4>
                    <ng-container
                      [ngTemplateOutlet]="itemList"
                      [ngTemplateOutletContext]="{ $implicit: r.receive }"
                    />
                  </section>
                  <section>
                    <h4>You give</h4>
                    <ng-container
                      [ngTemplateOutlet]="itemList"
                      [ngTemplateOutletContext]="{ $implicit: r.give }"
                    />
                  </section>
                </div>
                @if (r.stale) {
                  <p class="problems">
                    This trade can't be completed any more: close it and offer again.
                  </p>
                }
                <div class="line">
                  @if (r.answer) {
                    <button
                      type="button"
                      class="button-primary"
                      [disabled]="!!t.busy() || r.stale"
                      (click)="act(t.complete(r.trade))"
                    >
                      {{
                        t.busy() === r.trade.id
                          ? 'Saving…'
                          : r.trade.status === 'offered'
                            ? 'Accept as a gift'
                            : 'Confirm trade'
                      }}<span class="visually-hidden"> with {{ r.other }}</span>
                    </button>
                    @if (r.trade.status === 'offered') {
                      <button
                        type="button"
                        class="button"
                        [disabled]="!!t.busy() || !ready()"
                        (click)="pick(r.trade)"
                      >
                        Add items in return…<span class="visually-hidden"> for {{ r.other }}</span>
                      </button>
                    }
                  }
                  <button
                    type="button"
                    class="button"
                    [disabled]="!!t.busy()"
                    (click)="act(t.close(r.trade, r.answer ? 'declined' : 'cancelled'))"
                  >
                    {{ r.answer ? 'Decline' : 'Cancel trade'
                    }}<span class="visually-hidden"> with {{ r.other }}</span>
                  </button>
                </div>
              }
            </li>
          }
        </ul>
        <p class="hint" role="status">{{ t.status() }}</p>
        @if (t.error() ?? t.loadError(); as e) {
          <p class="problems" role="alert">{{ e }}</p>
        }
        @if (newProblem(); as p) {
          <p class="hint" id="new-trade-problem">{{ p }}</p>
        }
        <div class="actions">
          <button type="button" class="button" (click)="ref.close()">Close</button>
          <button
            type="button"
            class="button-primary"
            [disabled]="!!t.busy() || !!newProblem()"
            [attr.aria-describedby]="newProblem() ? 'new-trade-problem' : null"
            (click)="pick('new')"
          >
            New trade…
          </button>
        </div>
      }
    </div>
  `,
  styleUrls: ['../../../items/item-dialog.scss', './trade-dialog.scss'],
})
export class TradeDialog {
  protected readonly data = inject<TradeDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly itemData = inject(ItemDataService);
  private readonly injector = inject(Injector);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  protected readonly limit = TRADE_ITEMS_MAX;

  /** The picker: for a new trade, or for the items in return. */
  protected readonly picking = signal<'new' | WithId<Trade> | null>(null);
  protected readonly partnerId = signal<string | null>(null);
  protected readonly search = signal('');
  /** Row key -> the quantity as typed. */
  protected readonly chosen = signal<ReadonlyMap<string, string>>(new Map());

  protected readonly ready = computed(
    () => !!this.itemData.data() && this.data.store.inventoryState() === 'ready',
  );
  protected readonly heading = computed(() => {
    const p = this.picking();
    return !p
      ? 'Trades'
      : p === 'new'
        ? 'New trade'
        : `Items in return for ${this.data.trades.otherName(p)}`;
  });
  protected readonly known = (entry: CatalogEntry): KnownEffect[] =>
    this.data.store.knownEffectsOf(entry);

  // ---------------------------------------------------------------- the trades

  protected readonly tradeRows = computed(() => {
    const { trades } = this.data;
    return trades.trades().map((trade) => {
      const open = isOpen(trade);
      const answer = trades.needsAnswer(trade);
      const mine = trades.isMine(trade);
      const changed = trades.changed(trade);
      const other = trades.otherName(trade);
      return {
        trade,
        open,
        answer,
        other,
        stale: changed.length > 0,
        state: this.stateText(trade, other),
        give: open ? this.shown(mine ? trade.gives : trade.returns, changed) : [],
        receive: open ? this.shown(mine ? trade.returns : trade.gives, []) : [],
      };
    });
  });

  private stateText(trade: Trade, other: string): string {
    const { trades } = this.data;
    if (isOpen(trade)) {
      if (trades.needsAnswer(trade))
        return trade.status === 'offered'
          ? 'Offered to you: accept, add items in return, or decline.'
          : 'They added items in return: confirm or decline.';
      return `Waiting for ${other}.`;
    }
    const [gave, got] = trades.isMine(trade)
      ? [trade.givesText, trade.returnsText]
      : [trade.returnsText, trade.givesText];
    if (trade.status === 'completed') return `Completed. You gave: ${gave}. You received: ${got}.`;
    return `${trade.status === 'declined' ? 'Declined' : 'Cancelled'}${trades.closedByMe(trade) ? ' by you' : ''}. Nothing was moved.`;
  }

  /** Offered items as the Armory shows them. */
  private shown(items: readonly TradeItem[], changed: readonly string[]) {
    const docs = items.flatMap((i) => {
      const item = toInventoryItem(i.item);
      return item ? [{ ...item, id: i.itemId }] : [];
    });
    const catalog = this.catalogWith(docs);
    return docs.map((item) => {
      const entry = catalog ? (entryOf(item, catalog) ?? null) : null;
      return {
        id: item.id,
        item,
        entry,
        text: tradeItemText(entry ?? undefined, item),
        changed: changed.includes(item.id),
      };
    });
  }

  private catalogWith(docs: readonly WithId<InventoryItem>[]) {
    const data = this.itemData.data();
    return data && withCustomEntries(data.catalog, docs, data.spellsById);
  }

  // ---------------------------------------------------------------- the picker

  /** One open trade per pair of players. */
  protected readonly freePartners = computed(() => {
    const { trades } = this.data;
    const busy = new Set(
      trades
        .trades()
        .filter(isOpen)
        .flatMap((t) => t.players),
    );
    return trades.partners().filter((p) => !busy.has(p.uid));
  });
  /** Only ever the one picked: never somebody else when they become unavailable. */
  protected readonly partner = computed(() =>
    this.freePartners().find((p) => p.uid === this.partnerId()),
  );
  protected readonly newProblem = computed(() =>
    !this.data.trades.partners().length
      ? 'There is no other player in the campaign yet.'
      : !this.freePartners().length
        ? 'You already have an open trade with every other player: one at a time with each.'
        : !this.ready()
          ? 'Loading your items…'
          : null,
  );

  protected readonly rows = computed((): PickRow[] => {
    const { store, trades } = this.data;
    const items = store.items();
    const catalog = this.catalogWith(items);
    if (!catalog) return [];
    const context = {
      setAside: store.view()?.setAside,
      poisons: store.state()?.weaponPoisons,
      offered: trades.offered(),
    };
    return inventoryRows(items, catalog)
      .map((row): PickRow => {
        const free = row.docs.filter((d) => !tradeProblem(d, context));
        const docs = free.length ? free : row.docs;
        const max = docs.reduce((sum, d) => sum + d.quantity, 0);
        return {
          key: row.key,
          name: row.name,
          text: tradeItemText(row.entry, { ...docs[0], quantity: max }),
          problem: free.length ? null : tradeProblem(row.docs[0], context),
          docs,
          max,
          whole: max > 1 && !canSplit({ ...docs[0], quantity: max }),
        };
      })
      .sort((a, b) => Number(!!a.problem) - Number(!!b.problem));
  });
  protected readonly shownRows = computed(() => {
    const words = fold(this.search()).split(/\s+/).filter(Boolean);
    // Picked items stay in view.
    return this.rows().filter(
      (r) => this.chosen().has(r.key) || words.every((w) => fold(r.text).includes(w)),
    );
  });

  private readonly selection = computed(() => {
    const catalog = this.catalogWith(this.data.store.items());
    const picks: TradePick[] = [];
    const texts: string[] = [];
    let problem: string | null = null;
    for (const row of this.rows()) {
      const typed = this.chosen().get(row.key);
      if (typed === undefined) continue;
      const count = row.whole ? row.max : Number(typed);
      if (row.problem) problem ??= `${row.name}: ${row.problem}`;
      else if (!Number.isInteger(count) || count < 1 || count > row.max)
        problem ??= `${row.name}: a whole number from 1 to ${row.max}`;
      else {
        picks.push(...picksFrom(row.docs, count));
        const entry = catalog ? entryOf(row.docs[0], catalog) : undefined;
        texts.push(tradeItemText(entry, { ...row.docs[0], quantity: count }));
      }
    }
    return { picks, text: itemsText(texts), problem: problem ?? picksProblem(picks) };
  });
  protected readonly pickProblem = computed(() => {
    if (this.picking() === 'new' && !this.partner()) {
      const { trades } = this.data;
      const label = trades.partners().find((p) => p.uid === this.partnerId())?.label;
      return label
        ? `${label} has just opened a trade with you: go back to answer it, or pick somebody else`
        : 'Pick who to trade with';
    }
    return this.selection().problem;
  });
  protected readonly pickStatus = computed(() => {
    const { picks, text } = this.selection();
    return this.pickProblem() ?? `${picks.length} of ${TRADE_ITEMS_MAX}: ${text}`;
  });

  constructor() {
    void this.itemData.load();
    this.data.trades.status.set(null);
    this.data.trades.error.set(null);
  }

  protected toggle(row: PickRow): void {
    const next = new Map(this.chosen());
    if (!next.delete(row.key)) next.set(row.key, '1');
    this.chosen.set(next);
  }

  protected setCount(row: PickRow, text: string): void {
    this.chosen.set(new Map(this.chosen()).set(row.key, text));
  }

  protected pick(target: 'new' | WithId<Trade>): void {
    this.data.trades.status.set(null);
    this.data.trades.error.set(null);
    this.chosen.set(new Map());
    this.search.set('');
    this.partnerId.set(this.freePartners()[0]?.uid ?? null);
    this.picking.set(target);
    this.focusTitle();
  }

  protected back(): void {
    this.data.trades.error.set(null);
    this.picking.set(null);
    this.focusTitle();
  }

  protected async send(): Promise<void> {
    const target = this.picking();
    const { picks, text } = this.selection();
    const { trades } = this.data;
    if (!target || this.pickProblem() || trades.busy()) return;
    const partner = this.partner();
    const saved =
      target === 'new'
        ? !!partner && (await trades.offer(partner, picks, text))
        : await trades.addInReturn(target, picks, text);
    if (!saved) return;
    this.picking.set(null);
    this.focusTitle();
  }

  /** The buttons of an answered trade go away: keep the focus in the dialog. */
  protected async act(done: Promise<boolean>): Promise<void> {
    await done;
    this.focusTitle();
  }

  private focusTitle(): void {
    afterNextRender(() => this.title().nativeElement.focus(), { injector: this.injector });
  }
}

/** Opens the trades. */
@Injectable({ providedIn: 'root' })
export class TradeDialogService {
  private readonly dialog = inject(Dialog);

  open(data: TradeDialogData): void {
    this.dialog.open(TradeDialog, {
      data,
      ariaLabelledBy: 'trade-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#trade-title',
    });
  }
}
