import { inject, Injectable } from '@angular/core';
import { CatalogEntry } from '../../rules/catalog';
import {
  canRecharge,
  maxUses,
  RECHARGE_DC,
  rechargeRegain,
  usesLeft,
} from '../../rules/enchantment';
import {
  add,
  buy,
  drop,
  fillGem,
  readScroll,
  recharge,
  useCharge,
  useItem,
} from './logic/armory-actions';
import { inventoryRows, InventoryRow } from './logic/items';
import { scrollCast } from './logic/spell-text';
import { RechargeDialogService } from './parts/recharge-dialog';
import { refusal, RollOutcome, SheetRoller } from './roller';
import { SheetStore } from './sheet-store';

/** The class feature that makes reading scrolls never fail (Sorcerer, level 2). */
export const SCROLL_AND_RING = 'Scroll and Ring';

/**
 * Everything the Armory and the inventory do: buying and adding, using, dropping,
 * charges, soul gems and scrolls. The rules are in logic/armory-actions.ts; this puts
 * them together with the store (one batch per action), the dice and the dialogs.
 * Provided by the page. Each method returns the problem to show, or null.
 */
@Injectable()
export class InventoryActions {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly rechargeDialog = inject(RechargeDialogService);

  private characterName(): string {
    return this.store.character()?.name ?? 'Someone';
  }

  buy(entry: CatalogEntry, quantity: number): Promise<string | null> {
    const gold = this.store.state()?.gold ?? 0;
    return this.store.commitInventory(buy(entry, quantity, gold, this.characterName()));
  }

  add(entry: CatalogEntry, quantity: number): Promise<string | null> {
    return this.store.commitInventory(add(entry, quantity, this.characterName()));
  }

  use(row: InventoryRow): Promise<string | null> {
    if (!row.entry) return Promise.resolve('This item is still loading');
    return this.store.commitInventory(useItem(row.entry, row.docs, this.characterName()));
  }

  drop(row: InventoryRow, count: number): Promise<string | null> {
    return this.store.commitInventory(drop(row.name, row.docs, count));
  }

  useCharge(row: InventoryRow): Promise<string | null> {
    if (!row.entry) return Promise.resolve('This item is still loading');
    const cantAct = this.store.view()?.actProblem;
    if (cantAct) return Promise.resolve(cantAct);
    return this.store.commitInventory(useCharge(row.entry, row.docs[0], this.characterName()));
  }

  fillGem(row: InventoryRow, soul: number): Promise<string | null> {
    if (!row.entry) return Promise.resolve('This item is still loading');
    // A gem from a stack: any document of it (the largest is split).
    return this.store.commitInventory(fillGem(row.entry, row.docs[0], soul, this.characterName()));
  }

  /** The Enchant skill check parts (d20 + Int mod + Prof if proficient + fatigue...). */
  private enchantParts() {
    return this.store.view()?.skills.find((s) => s.skill.id === 'enchant')?.parts ?? [];
  }

  /**
   * Reads a scroll: an Enchant check against its DC (Novice 10 ... Master 18). Success
   * casts the spell with the scroll's DC 13 / +5 and offers its hit or damage roll; failure
   * crumbles it. Either way one scroll is used up, no magicka is spent, and it's logged.
   * Sorcerers with Scroll and Ring skip the check: always a success, as a bonus action.
   */
  async readScroll(row: InventoryRow): Promise<RollOutcome> {
    const entry = row.entry;
    const title = `Read ${row.name}`;
    const view = this.store.view();
    const scroll = entry?.scroll;
    const spell = this.store.data()?.spells.spells.find((s) => s.id === scroll?.spellId);
    if (!view || !entry || !scroll || !spell) return refusal(title, 'The sheet is still loading');
    if (view.actProblem) return refusal(title, view.actProblem);

    const sorcerer = view.features.some((f) => f.name === SCROLL_AND_RING);
    let success = true;
    let detail = `${SCROLL_AND_RING}: you never fail to read a scroll, and read it as a bonus action.`;
    let total: number | null = null;
    if (!sorcerer) {
      const check = this.roller.rollD20({
        title: `${title}: Enchant check (DC ${scroll.readDC})`,
        parts: this.enchantParts(),
      });
      total = check.total;
      success = (check.total ?? 0) >= scroll.readDC;
      detail = `Enchant check: ${check.detail} against DC ${scroll.readDC}`;
    }

    const problem = await this.store.commitInventory(
      readScroll(entry, row.docs, success, spell.name, this.characterName(), sorcerer),
    );
    if (problem) return refusal(title, problem);

    if (!success) {
      return {
        title,
        total,
        detail,
        critical: false,
        autoMiss: false,
        note: 'Failure: the scroll crumbles to nothing.',
        followUps: [],
      };
    }
    const cast = scrollCast(spell, scroll);
    return {
      title,
      total,
      detail,
      critical: false,
      autoMiss: false,
      note:
        `${spell.name} is cast (no magicka spent).` +
        (cast.saveDC !== null
          ? ` Targets make a ${spell.save} save against DC ${cast.saveDC}.`
          : ''),
      followUps: this.roller.spellFollowUps(spell.name, cast.hitParts, cast.damage),
    };
  }

  /**
   * Recharges an enchanted item with a filled soul gem: pick the item, then an Enchant
   * check against DC 10. The gem is used up either way (Azura's Star is emptied).
   * Returns null when the player cancels.
   */
  async recharge(gemRow: InventoryRow): Promise<RollOutcome | null> {
    const gem = gemRow.entry;
    const gemDoc = gemRow.docs[0];
    const title = `Recharge with ${gemRow.name}`;
    if (!gem || gem.soulCapacity === null) return refusal(title, 'Only a soul gem recharges items');
    if (gemDoc.soul === null) return refusal(title, 'This soul gem is empty: fill it first');

    const targets = inventoryRows(this.store.items(), this.store.catalog()).filter(
      (r) => canRecharge(r.entry) && r.docs[0].usesSpent > 0,
    );
    if (!targets.length) return refusal(title, 'None of your enchanted items has uses to regain');

    const key = await this.rechargeDialog.pick({
      gemName: gemRow.name,
      soul: gemDoc.soul,
      options: targets.map((t) => {
        const max = maxUses(t.entry)!;
        const regain = rechargeRegain(t.entry!, t.docs[0].usesSpent, gemDoc.soul!);
        return {
          key: t.key,
          label: `${t.name}: ${usesLeft(max, t.docs[0].usesSpent)}/${max} uses (+${regain} on a success)`,
        };
      }),
    });
    const target = targets.find((t) => t.key === key);
    if (!target) return null;

    const view = this.store.view();
    if (view?.actProblem) return refusal(title, view.actProblem);
    const check = this.roller.rollD20({
      title: `Recharge ${target.name}: Enchant check (DC ${RECHARGE_DC})`,
      parts: this.enchantParts(),
    });
    const success = (check.total ?? 0) >= RECHARGE_DC;
    const result = recharge(
      gem,
      gemDoc,
      target.entry!,
      target.docs[0],
      success,
      this.characterName(),
    );
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    return {
      ...check,
      title: `Recharge ${target.name}`,
      detail: `Enchant check: ${check.detail} against DC ${RECHARGE_DC}`,
      note: 'commit' in result ? result.commit.log.text : null,
      followUps: [],
    };
  }
}
