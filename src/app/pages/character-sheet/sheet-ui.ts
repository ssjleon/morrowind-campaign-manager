import { inject, Injectable } from '@angular/core';
import { FortifyTarget } from '../../models';
import { addCarry, addEffect, removeEffect, targetLabel } from './logic/actions';
import { SheetView } from './logic/derive';
import { newEffectId } from './logic/spell-effects';
import { CampaignMembership } from './campaign-membership';
import { CharacterOffers } from './character-offers';
import { CharacterTrades } from './character-trades';
import { CampaignDialogService } from './parts/campaign-dialog';
import { CarryDialogService } from './parts/carry-dialog';
import { FortifyDialogService } from './parts/fortify-dialog';
import { LevelDialogService } from './parts/level-dialog';
import { OffersDialogService } from './parts/offers-dialog';
import { TradeDialogService } from './parts/trade-dialog';
import { SheetStore } from './sheet-store';

/** Everything a Fortify effect can raise, in the order the form lists them. */
export function fortifyTargets(view: SheetView): { value: FortifyTarget; label: string }[] {
  const targets: FortifyTarget[] = [
    'health',
    'magicka',
    'fatigue',
    ...view.attributes.map((a) => a.id),
    'armorClass',
  ];
  return targets.map((value) => ({ value, label: targetLabel(view, value) }));
}

/** Things several sheet panels do (provided by the page). */
@Injectable()
export class SheetUi {
  private readonly store = inject(SheetStore);
  private readonly fortify = inject(FortifyDialogService);
  private readonly carry = inject(CarryDialogService);
  private readonly level = inject(LevelDialogService);
  private readonly membership = inject(CampaignMembership);
  private readonly campaignDialog = inject(CampaignDialogService);

  private readonly offers = inject(CharacterOffers);
  private readonly offersDialog = inject(OffersDialogService);
  private readonly trades = inject(CharacterTrades);
  private readonly tradeDialog = inject(TradeDialogService);

  /** Opens what the DM offers, to accept or decline. */
  openOffers(): void {
    if (this.store.readOnly()) return;
    this.offersDialog.open({
      offers: this.offers,
      known: (entry) => this.store.knownEffectsOf(entry),
    });
  }

  /** Opens the trades with the other players of the campaign. */
  openTrades(): void {
    if (this.store.readOnly() || !this.trades.campaignId()) return;
    this.tradeDialog.open({ trades: this.trades, store: this.store });
  }

  /** Opens the campaign dialog (join with a code, a pending request, or the campaign). */
  openCampaign(code?: string): void {
    const character = this.store.character();
    if (!character || this.store.readOnly()) return;
    this.campaignDialog.open({
      membership: this.membership,
      characterName: character.name,
      characterLevel: character.level,
      trades: { waiting: this.trades.waiting, open: () => this.openTrades() },
      ...(code ? { code } : {}),
    });
  }

  /** Opens the Level dialog (level up or down); the change is saved by the store. */
  openLevel(): void {
    const input = this.store.levelInput();
    if (!input || this.store.readOnly()) return;
    // The pages work with the maximums: wait for the equipment.
    const unknown = this.store.equipmentProblem();
    if (unknown) return this.store.notice.set(unknown);
    void this.level.open({ input, submit: (change) => this.store.changeLevel(change) });
  }

  /** Opens the Feather / Burden form. */
  openCarry(): void {
    if (!this.store.view() || this.store.readOnly()) return;
    this.carry.open({
      submit: (request) => {
        const state = this.store.state();
        if (!state) return 'The sheet is still loading';
        return this.store.apply(addCarry(state, { ...request, id: newEffectId() }));
      },
    });
  }

  /** Removes a Fortify, Feather or Burden effect, or ends a bound spell; the problem or null. */
  removeEffect(id: string): string | null {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return 'The sheet is still loading';
    return this.store.apply(removeEffect(state, view, id));
  }

  /** Opens the Fortify form with `target` preselected. */
  openFortify(target: FortifyTarget): void {
    const view = this.store.view();
    if (!view || this.store.readOnly()) return;
    this.fortify.open({
      targets: fortifyTargets(view),
      target,
      submit: (request) => {
        const state = this.store.state();
        const current = this.store.view();
        if (!state || !current) return 'The sheet is still loading';
        return this.store.apply(addEffect(state, current, { ...request, id: newEffectId() }));
      },
    });
  }
}
