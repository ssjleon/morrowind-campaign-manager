import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import {
  isOpen,
  needsAnswerFrom,
  otherParty,
  sameContent,
  sideOf,
  sortTrades,
  tradeCopy,
  TradePick,
} from '../../campaigns/trades';
import { AuthService } from '../../core/auth.service';
import { firestoreErrorCode, reportWriteError, withTimeout } from '../../core/firestore-errors';
import { Trade, WithId } from '../../models';
import { toInventoryItem } from '../../services/character-backend';
import {
  TradeActor,
  TradeBackend,
  TradeRefusedError,
  TradeResult,
} from '../../services/trade-backend';
import { CampaignMembership } from './campaign-membership';
import { SheetStore } from './sheet-store';

/** Another member of the campaign to trade with. */
export interface TradePartner {
  uid: string;
  characterId: string;
  /** "Manami (Alice)"; only the player's name for members accepted before trades existed. */
  label: string;
  playerName: string;
}

/** The last step is one write: whatever the connection does, it can't stop halfway. */
export const NO_ANSWER_LAST_STEP =
  "The server hasn't answered yet. The trade goes through completely or not at all: this window and your inventory show which one as soon as you're connected again.";
export const NO_ANSWER =
  "The server hasn't answered yet, so this may still be saved. The list above shows it once you're connected again.";

/**
 * The character's trades with the other players of its campaign (provided by the page), live.
 * Every step is a transaction in TradeBackend; the inventory's own listener shows what moved.
 * Nothing runs on the DM's read-only sheet.
 */
@Injectable()
export class CharacterTrades {
  private readonly store = inject(SheetStore);
  private readonly backend = inject(TradeBackend);
  private readonly membership = inject(CampaignMembership);
  private readonly auth = inject(AuthService);
  private readonly uid = computed(() => this.auth.user()?.uid ?? null);

  private readonly all = signal<WithId<Trade>[]>([]);
  /** This character's trades: open ones first, then the last one with each player. */
  readonly trades = computed(() => sortTrades(this.all()));
  /** Trades that wait for this player's answer: the count on the campaign button. */
  readonly waiting = computed(() => {
    const uid = this.uid();
    return uid ? this.all().filter((t) => needsAnswerFrom(t, uid)).length : 0;
  });
  readonly loadError = signal<string | null>(null);
  /** The trade being answered, or 'new'. */
  readonly busy = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly status = signal<string | null>(null);

  readonly campaignId = computed(() =>
    this.store.readOnly() ? null : (this.store.character()?.campaignId ?? null),
  );

  readonly partners = computed((): TradePartner[] => {
    const uid = this.uid();
    const campaign = this.membership.campaign();
    if (!uid || !campaign || campaign.status !== 'active' || !campaign.members[uid]) return [];
    return Object.entries(campaign.members)
      .filter(([id]) => id !== uid)
      .map(([id, m]) => ({
        uid: id,
        characterId: m.characterId,
        playerName: m.playerName,
        label: m.characterName ? `${m.characterName} (${m.playerName})` : m.playerName,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  /** Documents in this player's open trades -> who they were offered to. */
  readonly offered = computed((): ReadonlyMap<string, string> => {
    const uid = this.uid();
    const map = new Map<string, string>();
    for (const t of this.all().filter(isOpen)) {
      const mine = uid && sideOf(t, uid) === 'from' ? t.gives : t.returns;
      for (const i of mine) map.set(i.itemId, this.otherName(t));
    }
    return map;
  });

  constructor() {
    const characterId = computed(() => this.store.character()?.id ?? null);
    let stop: (() => void) | null = null;
    effect(() => {
      const campaignId = this.campaignId();
      const uid = this.uid();
      const id = characterId();
      untracked(() => {
        stop?.();
        stop = null;
        this.all.set([]);
        this.loadError.set(null);
        if (!campaignId || !uid || !id) return;
        stop = this.backend.watchMine(
          campaignId,
          uid,
          (trades) => {
            const before = this.waiting();
            const open = new Set(
              this.all()
                .filter(isOpen)
                .map((t) => t.key),
            );
            const seen = states(this.all());
            this.all.set(
              trades.filter((t) => (t.from.uid === uid ? t.from : t.to).characterId === id),
            );
            // They answered or closed it: "Nothing moves until they answer" is over.
            const closed = this.all().some(
              (t) => open.has(t.key) && !isOpen(t) && t.closedBy !== uid,
            );
            if (this.waiting() > before || closed) this.status.set(null);
            // The list now shows what became of a step whose answer was lost.
            const unanswered = [NO_ANSWER, NO_ANSWER_LAST_STEP].includes(this.error() ?? '');
            if (unanswered && states(this.all()) !== seen) this.error.set(null);
          },
          // Left or removed: nothing to answer any more.
          (error) => {
            this.all.set([]);
            if (this.campaignId() === campaignId)
              this.loadError.set(
                `Couldn't load your trades: ${reportWriteError('Loading the trades', error)}`,
              );
          },
        );
      });
    });
    inject(DestroyRef).onDestroy(() => stop?.());
  }

  isMine(trade: Trade): boolean {
    return trade.from.uid === this.uid();
  }

  needsAnswer(trade: Trade): boolean {
    const uid = this.uid();
    return !!uid && needsAnswerFrom(trade, uid);
  }

  closedByMe(trade: Trade): boolean {
    return trade.closedBy === this.uid();
  }

  otherName(trade: Trade): string {
    const other = otherParty(trade, this.uid() ?? '');
    const partner = this.partners().find((p) => p.uid === other.uid);
    // The trade has the name of a character whose player joined before `members` had it.
    if (partner && other.name) return `${other.name} (${partner.playerName})`;
    return partner?.label ?? other.name ?? 'another player';
  }

  /** Ids of this player's offered items that are gone or no longer what was offered. */
  changed(trade: Trade): string[] {
    if (!isOpen(trade) || this.store.inventoryState() !== 'ready') return [];
    const items = new Map(this.store.items().map((i) => [i.id, i]));
    return (this.isMine(trade) ? trade.gives : trade.returns)
      .filter((offered) => {
        const now = items.get(offered.itemId);
        const then = toInventoryItem(offered.item);
        if (!now || now.equipped || !then) return true;
        const { id: _id, ...item } = now;
        return !sameContent(tradeCopy({ ...item }), tradeCopy({ ...then }));
      })
      .map((offered) => offered.itemId);
  }

  offer(partner: TradePartner, picks: readonly TradePick[], text: string): Promise<boolean> {
    return this.run('new', NO_ANSWER, async (campaignId, me) => {
      await this.backend.offer(campaignId, me, partner, picks, text);
      return `Offered to ${partner.label}. Nothing moves until they answer.`;
    });
  }

  addInReturn(trade: WithId<Trade>, picks: readonly TradePick[], text: string): Promise<boolean> {
    const other = this.otherName(trade);
    return this.run(trade.id, NO_ANSWER, async (campaignId, me) =>
      said(
        await this.backend.counter(campaignId, trade, me, picks, text),
        `Added. ${other} now confirms or declines.`,
      ),
    );
  }

  /** The last step: a gift accepted, or the items in return confirmed. */
  complete(trade: WithId<Trade>): Promise<boolean> {
    const other = this.otherName(trade);
    return this.run(trade.id, NO_ANSWER_LAST_STEP, async (campaignId, me) =>
      said(
        await this.backend.complete(campaignId, trade, me),
        `Trade with ${other} completed: what you received is in your inventory.`,
      ),
    );
  }

  close(trade: WithId<Trade>, status: 'declined' | 'cancelled'): Promise<boolean> {
    const other = this.otherName(trade);
    return this.run(trade.id, NO_ANSWER, async (campaignId, me) =>
      said(
        await this.backend.close(campaignId, trade, me, status, other),
        `You ${status} the trade with ${other}. Nothing was moved.`,
      ),
    );
  }

  /** One step at a time; true when it was saved (or had already been answered). */
  private async run(
    key: string,
    noAnswer: string,
    send: (campaignId: string, me: TradeActor) => Promise<string>,
  ): Promise<boolean> {
    const campaignId = this.campaignId();
    const uid = this.uid();
    const character = this.store.character();
    if (!campaignId || !uid || !character || this.busy()) return false;
    this.busy.set(key);
    this.error.set(null);
    this.status.set(null);
    try {
      const me = { uid, characterId: character.id, name: character.name };
      this.status.set(await withTimeout(send(campaignId, me)));
      return true;
    } catch (error) {
      this.error.set(
        error instanceof TradeRefusedError
          ? error.message
          : ['timeout', 'unavailable'].includes(firestoreErrorCode(error))
            ? noAnswer
            : `Nothing was saved: ${reportWriteError('Trading', error)}`,
      );
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}

const said = (result: TradeResult, done: string) =>
  result === 'done' ? done : 'This trade was already answered, cancelled or replaced.';

const states = (trades: readonly Trade[]) => trades.map((t) => `${t.key} ${t.status}`).join(',');
