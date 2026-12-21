import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { needsNote, offerName, sortOffers } from '../../campaigns/offers';
import { AuthService } from '../../core/auth.service';
import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import { Offer, WithId } from '../../models';
import { OfferBackend } from '../../services/offer-backend';
import { SheetStore } from './sheet-store';

/**
 * What the DM offers this character (provided by the page), live while it is in a campaign.
 * Accept adds the item, closes the offer and writes the Journal in one transaction
 * (OfferBackend), so a second click or tab can't add it twice; the inventory's own listener
 * then shows it. New and withdrawn offers are written to the Journal here, once: only the
 * owner's app may write it. Nothing runs on the DM's read-only sheet.
 */
@Injectable()
export class CharacterOffers {
  private readonly store = inject(SheetStore);
  private readonly backend = inject(OfferBackend);
  private readonly auth = inject(AuthService);

  private readonly all = signal<WithId<Offer>[]>([]);
  /** Waiting for an answer, newest first. */
  readonly pending = computed(() => sortOffers(this.all().filter((o) => o.status === 'pending')));
  /** The offer being answered. */
  readonly busy = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly status = signal<string | null>(null);
  /** Journal lines already asked for (a snapshot may repeat before the write lands). */
  private readonly noted = new Set<string>();

  /** The campaign whose offers are watched; null outside one and on the read-only sheet. */
  readonly campaignId = computed(() =>
    this.store.readOnly() ? null : (this.store.character()?.campaignId ?? null),
  );

  constructor() {
    const uid = computed(() => this.auth.user()?.uid ?? null);
    const characterId = computed(() => this.store.character()?.id ?? null);
    let stop: (() => void) | null = null;
    effect(() => {
      const campaignId = this.campaignId();
      const player = uid();
      const id = characterId();
      untracked(() => {
        stop?.();
        stop = null;
        this.all.set([]);
        if (!campaignId || !player || !id) return;
        stop = this.backend.watchMine(
          campaignId,
          player,
          (offers) => {
            const mine = offers.filter((o) => o.characterId === id);
            this.all.set(mine);
            for (const o of mine) this.note(campaignId, o);
          },
          // Left or removed: nothing to answer any more.
          () => this.all.set([]),
        );
      });
    });
    inject(DestroyRef).onDestroy(() => stop?.());
  }

  private note(campaignId: string, offer: WithId<Offer>): void {
    const key = `${offer.id}:${offer.status}`;
    if (!needsNote(offer) || this.noted.has(key)) return;
    this.noted.add(key);
    this.backend.note(campaignId, offer.id).catch((error) => {
      // It is written on the next visit.
      this.noted.delete(key);
      reportWriteError('Writing an offer to the Journal', error);
    });
  }

  accept(offer: WithId<Offer>): Promise<void> {
    return this.answer(offer, `${offerName(offer)} is in your inventory.`, (campaignId) =>
      this.backend.accept(campaignId, offer.id),
    );
  }

  decline(offer: WithId<Offer>): Promise<void> {
    return this.answer(offer, `Declined ${offerName(offer)}.`, (campaignId) =>
      this.backend.decline(campaignId, offer.id),
    );
  }

  private async answer(
    offer: WithId<Offer>,
    done: string,
    send: (campaignId: string) => ReturnType<OfferBackend['accept']>,
  ): Promise<void> {
    const campaignId = this.campaignId();
    if (!campaignId || this.busy()) return;
    this.busy.set(offer.id);
    this.error.set(null);
    this.status.set(null);
    try {
      const result = await withTimeout(send(campaignId));
      this.status.set(
        result === 'done' ? done : `${offerName(offer)} was already answered or withdrawn.`,
      );
    } catch (error) {
      this.error.set(`Your answer wasn't saved: ${reportWriteError('Answering an offer', error)}`);
    } finally {
      this.busy.set(null);
    }
  }
}
