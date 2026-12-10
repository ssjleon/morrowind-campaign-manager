import { inject, Injectable } from '@angular/core';
import { CatalogEntry } from '../../rules/catalog';
import { chargeAfterRecharge, isSpent, RECHARGE_DC, usesFromCharge } from '../../rules/enchantment';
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
import { RollPart, Spell } from '../../models';
import {
  ARTIFICER_BONUS,
  enchantableProblem,
  enchantFeatures,
  EnchantFeatures,
  Maker,
  scaledSpell,
  SOUL_SAVER_MIN,
} from '../../rules/enchanting';
import { enchantPreview, enchantResult, EnchantInput } from './logic/enchanting';
import { inventoryRows, InventoryRow } from './logic/items';
import { scrollCast } from './logic/spell-text';
import { EnchantDialogService } from './parts/enchant-dialog';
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
  private readonly enchantDialog = inject(EnchantDialogService);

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

  /** The class features that change enchanting (Steady Hands, Artificer, Soul Saver...). */
  private features(): EnchantFeatures {
    return enchantFeatures(this.store.view()?.features.map((f) => f.name) ?? []);
  }

  /**
   * The Enchant skill check parts (d20 + Int mod + Prof if proficient + fatigue...), and
   * Artificer's +2 to Enchant checks.
   */
  private enchantParts(): RollPart[] {
    const parts = this.store.view()?.skills.find((s) => s.skill.id === 'enchant')?.parts ?? [];
    return this.features().artificer
      ? [...parts, { label: 'Artificer', value: ARTIFICER_BONUS }]
      : parts;
  }

  /** The maker's numbers: Int mod, proficiency bonus, proficient in Enchant. */
  private maker(): Maker {
    const view = this.store.view();
    return {
      intMod: view?.mods.intelligence ?? 0,
      proficiencyBonus: view?.proficiencyBonus ?? 0,
      proficientInEnchant: view?.skills.find((s) => s.skill.id === 'enchant')?.proficient ?? false,
    };
  }

  /**
   * An Enchant check against `dc`, logged. With `twice` (Steady Hands) it is rolled twice
   * and the higher result kept. After a failure with Soul Saver, a d20: 11+ keeps the soul.
   */
  private enchantCheck(
    title: string,
    dc: number,
    twice: boolean,
  ): { outcome: RollOutcome; success: boolean; soulSaved: boolean; notes: string[] } {
    const request = { title: `${title}: Enchant check (DC ${dc})`, parts: this.enchantParts() };
    const first = this.roller.rollD20(request);
    let best = first;
    const notes: string[] = [];
    if (twice) {
      const second = this.roller.rollD20(request);
      if ((second.total ?? 0) > (first.total ?? 0)) best = second;
      notes.push(`Steady Hands: rolled ${first.total} and ${second.total}, kept ${best.total}.`);
    }
    const success = (best.total ?? 0) >= dc;
    let soulSaved = false;
    if (!success && this.features().soulSaver) {
      const saver = this.roller.rollD20({ title: 'Soul Saver', parts: [] });
      soulSaved = (saver.total ?? 0) >= SOUL_SAVER_MIN;
      notes.push(
        `Soul Saver: d20 ${saver.total}, ${soulSaved ? 'the soul stays in the gem' : 'the soul is lost'}.`,
      );
    }
    return { outcome: best, success, soulSaved, notes };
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

    // A homemade scroll casts its spells at the strength and duration the maker chose.
    const spellsById = new Map((this.store.data()?.spells.spells ?? []).map((s) => [s.id, s]));
    const cast: Spell[] = scroll.spells
      ? scroll.spells.flatMap((c) => {
          const s = spellsById.get(c.spellId);
          return s ? [scaledSpell(s, c)] : [];
        })
      : [spell];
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

    const names = cast.map((s) => s.name).join(' and ');
    const problem = await this.store.commitInventory(
      readScroll(entry, row.docs, success, names, this.characterName(), sorcerer),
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
    const notes = cast.map((s) => {
      const numbers = scrollCast(s, scroll);
      return numbers.saveDC !== null
        ? ` Targets make a ${s.save} save against DC ${numbers.saveDC} (${s.name}).`
        : '';
    });
    return {
      title,
      total,
      detail,
      critical: false,
      autoMiss: false,
      note: `${names} ${cast.length > 1 ? 'are' : 'is'} cast (no magicka spent).` + notes.join(''),
      followUps: cast.flatMap((s) => {
        const numbers = scrollCast(s, scroll);
        return this.roller.spellFollowUps(s.name, numbers.hitParts, numbers.damage);
      }),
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
      (r) => r.uses?.kind === 'charge' && isSpent(r.uses),
    );
    if (!targets.length) return refusal(title, 'None of your enchanted items has uses to regain');

    const key = await this.rechargeDialog.pick({
      gemName: gemRow.name,
      soul: gemDoc.soul,
      options: targets.map((t) => {
        const u = t.uses as Extract<InventoryRow['uses'], { kind: 'charge' }>;
        const after = chargeAfterRecharge(u.charge, u.full, gemDoc.soul!);
        return {
          key: t.key,
          label: `${t.name}: charge ${u.charge}/${u.full}, ${u.left} of ${u.max} uses (${after}/${u.full}, ${usesFromCharge(after, u.cost)} uses on a success)`,
        };
      }),
    });
    const target = targets.find((t) => t.key === key);
    if (!target) return null;

    const view = this.store.view();
    if (view?.actProblem) return refusal(title, view.actProblem);
    const {
      outcome: check,
      success,
      soulSaved,
      notes,
    } = this.enchantCheck(`Recharge ${target.name}`, RECHARGE_DC, false);
    const result = recharge(
      gem,
      gemDoc,
      target.entry!,
      target.docs[0],
      success,
      this.characterName(),
      soulSaved,
    );
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    return {
      ...check,
      title: `Recharge ${target.name}`,
      detail: `Enchant check: ${check.detail} against DC ${RECHARGE_DC}`,
      note: ['commit' in result ? result.commit.log.text : '', ...notes].filter(Boolean).join(' '),
      followUps: [],
    };
  }

  /**
   * Enchants an item or writes a scroll with a filled soul gem (Armory, Enchanting): the
   * dialog picks the item, kind, spells, strength, duration and name; then the Enchant check
   * (twice with Steady Hands), and one batch with the made item, the item or parchment, the
   * gem and the log line. Returns null when the player cancels.
   */
  async enchant(gemRow: InventoryRow): Promise<RollOutcome | null> {
    const gem = gemRow.entry;
    const gemDoc = gemRow.docs[0];
    const title = `Enchant with ${gemRow.name}`;
    const view = this.store.view();
    if (!view) return refusal(title, 'The sheet is still loading');
    if (!gem || gem.soulCapacity === null) return refusal(title, 'Only a soul gem enchants items');
    if (gemDoc.soul === null) return refusal(title, 'This soul gem is empty: fill it first');
    if (view.actProblem) return refusal(title, view.actProblem);

    const rows = inventoryRows(this.store.items(), this.store.catalog()).filter(
      (r) => r.entry && enchantableProblem(r.entry) === null,
    );
    if (!rows.length) {
      return refusal(
        title,
        'You have nothing to enchant: an unenchanted weapon, armor, clothing, or Blank Parchment',
      );
    }
    const spells = view.spells.map((s) => s.spell);
    if (!spells.length) return refusal(title, 'You know no spells to bind');

    const maker = this.maker();
    const features = this.features();
    const base = { gem, gemDoc, maker, features };
    const plan = await this.enchantDialog.open({
      gemName: gemRow.name,
      soul: gemDoc.soul,
      rows,
      spells,
      base,
      checkBonus: this.enchantParts().reduce((sum, p) => sum + p.value, 0),
    });
    if (!plan) return null;
    const row = rows.find((r) => r.key === plan.rowKey);
    if (!row?.entry) return refusal(title, 'That item is gone');
    const byId = new Map(spells.map((s) => [s.id, s]));
    const input: EnchantInput = {
      ...base,
      item: row.entry,
      itemDocs: row.docs,
      kind: plan.kind,
      spells: plan.spells.flatMap((choice) => {
        const spell = byId.get(choice.spellId);
        return spell ? [{ spell, choice }] : [];
      }),
      name: plan.name,
    };
    const preview = enchantPreview(input);
    if (preview.problem) return refusal(title, preview.problem);

    const now = this.store.view();
    if (now?.actProblem) return refusal(title, now.actProblem);
    const check = this.enchantCheck(plan.name, preview.dc, features.steadyHands);
    const result = enchantResult(
      input,
      { success: check.success, soulSaved: check.soulSaved },
      this.characterName(),
    );
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    return {
      ...check.outcome,
      title: plan.kind === 'scroll' ? `Write ${plan.name}` : `Enchant ${plan.name}`,
      detail: `Enchant check: ${check.outcome.detail} against DC ${preview.dc}`,
      note: ['commit' in result ? result.commit.log.text : '', ...check.notes]
        .filter(Boolean)
        .join(' '),
      followUps: [],
    };
  }
}
