import { curedBy, nameList } from '../../rules/diseases';
import { inject, Injectable } from '@angular/core';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import {
  APPARATUS_KINDS,
  APPARATUS_NAME,
  apparatusText,
  bestApparatus,
  brewPotion,
  brewQuality,
  knownEffects,
  potionEffectsText,
  potionEffectText,
  sharedEffects,
} from '../../rules/alchemy';
import { boundCheck } from '../../rules/bound';
import { CatalogEntry } from '../../rules/catalog';
import { entryOf } from '../../rules/equipment';
import {
  coatAction,
  coating,
  coatProblem,
  POISON_ROUNDS,
  POISONER,
  poisonDamage,
  poisonHitText,
} from '../../rules/poisons';
import { ModeSource } from '../../rules/roll-mode';
import { mustReplace, SUMMONABLE, summonsOf } from '../../rules/creatures';
import { listPrice, sellTotal } from '../../rules/selling';
import { strikeOf } from '../../rules/strikes';
import {
  BrewIngredient,
  brewResult,
  coatWeaponResult,
  eatIngredient,
  hitSpend,
  renameBrew,
  strikeDC,
  wipePoison,
} from './logic/alchemy-actions';
import {
  diceTwice,
  OVERCHARGE_DC_BONUS,
  OverchargeChoice,
  overchargedDC,
  overchargeText,
  usedOf,
} from '../../rules/overcharge';
import { AttackView } from './logic/derive';
import { notNormalText, PickedAmmo, pickUp, pieceDocs, shoot } from './logic/ammo';
import { QuantityDialogService } from './parts/quantity-dialog';
import { DamageDialogService } from './parts/damage-dialog';
import { RepairDialogService } from './parts/repair-dialog';
import { ThiefDialogService } from './parts/thief-dialog';
import { LIGHT_FINGERS, thiefJob, ThiefOutcome, thiefOutcome } from '../../rules/thieves-tools';
import { thiefResult } from './logic/thief-actions';
import {
  damageItem,
  floorFor,
  paySmith,
  repairItem,
  repairProblem,
  smithPrice,
} from './logic/durability-actions';
import { BrewDialogService } from './parts/brew-dialog';
import { CoatDialogService } from './parts/coat-dialog';
import { DamageOption, FollowUp } from './roller';
import { chargeAfterRecharge, isSpent, RECHARGE_DC, usesFromCharge } from '../../rules/enchantment';
import { aSave, dcSentence, formatBonus } from '../../rules/roll-parts';
import {
  add,
  InventoryResult,
  buy,
  countedName,
  drop,
  fillGem,
  readScroll,
  recharge,
  magickaRecharge,
  sell,
  sellProblem,
  takeFrom,
  useCharge,
  useItem,
} from './logic/armory-actions';
import { CreatureEffect, RollPart, Spell } from '../../models';
import {
  ARTIFICER_BONUS,
  enchantableProblem,
  enchantFeatures,
  MASTER_ARTIFICER_BONUS,
  EnchantFeatures,
  Maker,
  scaledSpell,
  SOUL_SAVER_MIN,
} from '../../rules/enchanting';
import { spellHealing } from '../../rules/spell-rolls';
import { enchantPreview, enchantResult, EnchantInput, hoardScroll } from './logic/enchanting';
import { inventoryRows, InventoryRow } from './logic/items';
import { scrollDetails } from './logic/scroll-details';
import {
  boundIdsOf,
  EffectGain,
  curedNames,
  gainsOfEating,
  gainsOfPotion,
  gainsOfSpells,
  gainsOfUse,
  isSummonGain,
  withItemGains,
} from './logic/spell-effects';
import { scrollCast } from './logic/spell-text';
import { EnchantDialogService } from './parts/enchant-dialog';
import { RechargeDialogService } from './parts/recharge-dialog';
import { refusal, RollOutcome, SheetRoller } from './roller';
import { spendDamageOptions } from './logic/feature-actions';
import { LogLine, pools, withPools } from './logic/actions';
import type { SheetState } from './logic/derive';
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
  private readonly brewDialog = inject(BrewDialogService);
  private readonly coatDialog = inject(CoatDialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly damageDialog = inject(DamageDialogService);
  private readonly repairDialog = inject(RepairDialogService);
  private readonly thiefDialog = inject(ThiefDialogService);
  private readonly quantity = inject(QuantityDialogService);

  private characterName(): string {
    return this.store.character()?.name ?? 'Someone';
  }

  buy(entry: CatalogEntry, quantity: number): Promise<string | null> {
    const gold = this.store.state()?.gold ?? 0;
    const discount = this.store.view()?.priceDiscount ?? null;
    return this.store.commitInventory(buy(entry, quantity, gold, this.characterName(), discount));
  }

  add(entry: CatalogEntry, quantity: number): Promise<string | null> {
    return this.store.commitInventory(add(entry, quantity, this.characterName()));
  }

  drop(row: InventoryRow, count: number): Promise<string | null> {
    return this.store.commitInventory(drop(row.name, row.docs, count));
  }

  /** What one of this row is worth (rules/selling.ts), or null. */
  private priceOf(row: InventoryRow): number | null {
    return row.entry ? listPrice(row.entry, row.docs[0], this.store.catalog()) : null;
  }

  /** Why Sell is disabled for this row, or null. */
  sellBlocked(row: InventoryRow): string | null {
    if (!row.entry) return 'This item is still loading';
    return sellProblem(row.entry, row.docs, this.priceOf(row));
  }

  /** The gold `count` of this row bring, Trader's Eye included. */
  sellValue(row: InventoryRow, count: number): number {
    const price = this.priceOf(row);
    if (!row.entry || !price) return 0;
    return sellTotal(row.entry, price, count, this.store.view()?.priceDiscount ?? null);
  }

  sell(row: InventoryRow, count: number): Promise<string | null> {
    if (!row.entry) return Promise.resolve('This item is still loading');
    return this.store.commitInventory(
      sell({
        entry: row.entry,
        docs: row.docs,
        price: this.priceOf(row),
        count,
        gold: this.store.state()?.gold ?? 0,
        characterName: this.characterName(),
        bonus: this.store.view()?.priceDiscount ?? null,
      }),
    );
  }

  /** Spells on carried scrolls the character doesn't know, Expert or lower (Master Artificer). */
  private scrollSpells(knownIds: ReadonlySet<string>): { spell: Spell; row: InventoryRow }[] {
    const all = this.store.data()?.spells.spells ?? [];
    const found = new Map<string, { spell: Spell; row: InventoryRow }>();
    for (const row of inventoryRows(this.store.items(), this.store.catalog())) {
      const id = row.entry?.scroll?.spellId;
      const spell = id ? all.find((s) => s.id === id) : undefined;
      if (spell && !knownIds.has(spell.id) && spell.levelRank <= 4 && !found.has(spell.id)) {
        found.set(spell.id, { spell, row });
      }
    }
    return [...found.values()];
  }

  /** Scroll Hoard (Enchanter 17): the free scroll and the feature's use, in one batch. */
  writeHoardScroll(spellId: string, state: SheetState, log: LogLine): Promise<string | null> {
    const spell = this.store.data()?.spells.spells.find((s) => s.id === spellId);
    if (!spell) return Promise.resolve('Pick a spell');
    return this.store.commitInventory({
      commit: { create: [hoardScroll(spell, this.maker())], state, log },
    });
  }

  /** Master Enchanter (Bard tale): whether the character can recharge with magicka. */
  canRechargeWithMagicka(): boolean {
    return this.features().masterEnchanter;
  }

  /** Master Enchanter: magicka into an item's charge, in one batch with the play state. */
  rechargeWithMagicka(row: InventoryRow, magicka: number): Promise<string | null> {
    const state = this.store.state();
    const view = this.store.view();
    if (!row.entry || !state || !view) return Promise.resolve('This item is still loading');
    if (!this.canRechargeWithMagicka()) return Promise.resolve('You don’t have Master Enchanter');
    const now = pools(state, view);
    const result = magickaRecharge(
      row.entry,
      row.docs[0],
      magicka,
      now.magicka,
      this.characterName(),
    );
    if ('problem' in result) return Promise.resolve(result.problem);
    const next = withPools(state, view, { ...now, magicka: now.magicka - result.spent });
    return this.store.commitInventory({ commit: { ...result.commit, state: next } });
  }

  /** Overcharge Item (Enchanter 11): whether the character can overcharge. */
  canOvercharge(): boolean {
    return this.features().overchargeItem;
  }

  /** Spends one use of a Strikes enchantment by hand (Used ones: `useEnchantment`). */
  useCharge(row: InventoryRow): Promise<string | null> {
    if (!row.entry) return Promise.resolve('This item is still loading');
    const cantAct = this.store.view()?.actProblem;
    if (cantAct) return Promise.resolve(cantAct);
    if (row.unusable) return Promise.resolve(row.unusable);
    return this.store.commitInventory(useCharge(row.entry, row.docs[0], this.characterName()));
  }

  /**
   * Uses a Used enchantment (Overcharge Item: `overcharge`, two uses for dice twice or
   * DC +2): spends the use, then rolls the dice that need no hit (healing, a save's
   * damage) and offers the spell attack, whose damage follows a hit (doubled on a
   * critical, on top of the overcharge).
   */
  async useEnchantment(
    row: InventoryRow,
    overcharge: OverchargeChoice | null = null,
  ): Promise<RollOutcome | null> {
    const title = overcharge ? `${row.name} (overcharged)` : row.name;
    if (!row.entry) return refusal(title, 'This item is still loading');
    if (overcharge && !this.canOvercharge())
      return refusal(title, 'You don’t have Overcharge Item');
    const cantAct = this.store.view()?.actProblem;
    if (cantAct) return refusal(title, cantAct);
    if (row.unusable) return refusal(title, row.unusable);
    const gains = await this.askGains(gainsOfUse(row.entry, this.summonTimes()));
    if (!gains) return null;
    const check = await this.checkGains(gains);
    if (check === 'cancelled') return null;
    if (check) return refusal(title, check);
    const result = this.withGains(
      useCharge(row.entry, row.docs[0], this.characterName(), overcharge),
      gains,
    );
    if ('problem' in result) return refusal(title, result.problem);
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    const used = usedOf(row.entry, overcharge);
    const notes = [`${result.commit.log.text}.`];
    if (used?.saveDC != null) {
      notes.push(
        overcharge === 'dc'
          ? `Save DC ${used.saveDC} (${used.saveDC - OVERCHARGE_DC_BONUS} + ${OVERCHARGE_DC_BONUS}, Overcharge).`
          : `Save DC ${used.saveDC} (the item's own).`,
      );
    } else if (overcharge === 'dc') notes.push(`Overcharged: its DC +${OVERCHARGE_DC_BONUS}.`);
    const onHit = (used?.rolls ?? []).filter((r) => r.onHit);
    const now = (used?.rolls ?? []).filter((r) => !r.onHit);
    const followUps =
      used?.hitParts && onHit.length
        ? [
            this.roller.hitFollowUp({
              title: `${row.name} attack`,
              parts: used.hitParts,
              hit: true,
              damage: onHit.map((r) => ({ label: r.label, formula: r.formula, onHit: true })),
            }),
          ]
        : [];
    if (now.length) {
      return this.roller.rollDamageGroup(
        title,
        now.map((r) => ({ label: r.label, formula: r.formula, onHit: false })),
        false,
        notes,
        followUps,
        'effect',
      );
    }
    return {
      title,
      total: null,
      detail: used?.text ?? row.entry.enchantment?.text ?? '',
      critical: false,
      autoMiss: false,
      note: notes.join(' '),
      followUps,
    };
  }

  /** The action, with what it puts on the character (Feather...) in the same batch. */
  private withGains(result: InventoryResult, gains: readonly EffectGain[]): InventoryResult {
    const { effects = [], addedDefenses = [] } = this.store.state() ?? {};
    return withItemGains(result, { effects, addedDefenses }, gains, this.roller.effectTools);
  }

  /**
   * Before anything is paid for a bound weapon, armor or shield (a spell, a scroll, an item):
   * the reason it can't be used, or null. A two-handed weapon and a bound shield don't go
   * together: the player is asked whether the active one may end ('cancelled': no).
   */
  async checkGains(gains: readonly EffectGain[]): Promise<string | null> {
    const ids = boundIdsOf(gains);
    const view = this.store.view();
    if (!ids.length) return null;
    if (!view) return 'The sheet is still loading';
    const effects = this.store.state()?.effects ?? [];
    const check = boundCheck(ids, effects, this.store.catalog(), view.proficiencies);
    if ('problem' in check) return check.problem;
    if (!check.asks.length) return null;
    const names = check.asks.join(' and ');
    const ok = await this.confirm.ask({
      title: `End ${names}?`,
      message: `A two-handed weapon and a shield don't go together: ${names} ends if you go on.`,
      confirmLabel: 'Go on',
    });
    return ok ? null : 'cancelled';
  }

  /** Binder, Bound Commander: how many times as long the character's summons last. */
  private summonTimes(): number {
    return this.store.view()?.creatureOwner.summonTimes ?? 1;
  }

  /**
   * The questions gains need before anything is paid: cures (askCure), and which active summon a
   * new one replaces when there is no room. Null when the player cancels.
   */
  async askGains(gains: readonly EffectGain[]): Promise<EffectGain[] | null> {
    const cured = await this.askCure(gains);
    const owner = this.store.view()?.creatureOwner;
    const wanted = cured?.filter(isSummonGain) ?? [];
    if (!cured || !wanted.length || !owner) return cured;
    const active = summonsOf(this.store.state()?.effects ?? []);
    const names = nameList(wanted.map((g) => SUMMONABLE[g.creature].name));
    const replaces = await this.pickReplaced(
      active,
      mustReplace(active.length, wanted.length, owner.limits.summon),
      names,
    );
    if (!replaces) return null;
    return cured.map((g) =>
      isSummonGain(g)
        ? { ...g, temp: owner.summonTemp, replaces: g === wanted[0] ? replaces : [] }
        : g,
    );
  }

  /** Asks which `count` of the active summons go; their ids, or null when cancelled. */
  private async pickReplaced(
    active: readonly CreatureEffect[],
    count: number,
    names: string,
  ): Promise<string[] | null> {
    if (count >= active.length) {
      if (!count) return [];
      const old = nameList(active.map((c) => c.name));
      const ok = await this.confirm.ask({
        title: `Replace ${old}?`,
        message: `There is no room for another summon: ${old} ${active.length > 1 ? 'disappear' : 'disappears'} when ${names} ${names.includes(' and ') ? 'appear' : 'appears'}.`,
        confirmLabel: 'Replace',
      });
      return ok ? active.map((c) => c.id) : null;
    }
    const gone: string[] = [];
    while (gone.length < count) {
      const left = active.filter((c) => !gone.includes(c.id));
      const picked = await this.confirm.choose({
        title: `Which summon does ${names} replace?`,
        message: 'There is no room for another one.',
        choices: left.map((c) => ({
          id: c.id,
          label: `${c.name}${c.duration ? ` (${c.duration})` : ''}`,
        })),
      });
      if (!picked) return null;
      gone.push(picked);
    }
    return gone;
  }

  /**
   * Before a cure is paid for, when it would end a disease: who it is for (Rilm's Gift,
   * Panacea) and whether Sanies Lupinus' three days are over (nothing counts them). Returns
   * the gains with the answers, or null when the player cancels.
   */
  async askCure(gains: readonly EffectGain[]): Promise<EffectGain[] | null> {
    const effects = this.store.state()?.effects ?? [];
    const out: EffectGain[] = [];
    let sanies: boolean | null = null;
    for (const gain of gains) {
      if (gain.kind !== 'cure') {
        out.push(gain);
        continue;
      }
      const cured = curedBy(effects, gain.cures);
      if (!cured.length) continue;
      if (gain.target === 'anyone') {
        const who = await this.confirm.choose({
          title: `Who is ${gain.source} for?`,
          message: `On yourself it cures ${nameList(cured.map((d) => d.source))}.`,
          choices: [
            { id: 'self', label: 'Myself' },
            { id: 'other', label: 'Someone else' },
          ],
        });
        if (!who) return null;
        if (who === 'other') continue;
      }
      if (sanies === null && cured.some((d) => d.kind === 'lycanthropy')) {
        const time = await this.confirm.choose({
          title: 'Is it still within three days?',
          message:
            'Cure Common Disease ends Sanies Lupinus only within three days of catching it. Afterwards only a quest does.',
          choices: [
            { id: 'yes', label: 'Yes, cure it' },
            { id: 'no', label: 'No, it stays' },
          ],
        });
        if (!time) return null;
        sanies = time === 'yes';
      }
      out.push({ ...gain, sanies: sanies ?? true });
    }
    return out;
  }

  /** "Cured of Witbane." for the result, or nothing. */
  private curedNote(cured: readonly string[]): string[] {
    return cured.length ? [`Cured of ${nameList(cured)}.`] : [];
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
      bonus: this.features().masterArtificer ? MASTER_ARTIFICER_BONUS : 0,
    };
  }

  /**
   * What gives a check of this skill advantage or disadvantage. Making an item or a potion
   * with Steady Hands ("roll twice and use the higher result") is advantage.
   */
  private craftModes(skillId: 'enchant' | 'alchemy', making: boolean): ModeSource[] {
    const modes = this.store.view()?.skills.find((s) => s.skill.id === skillId)?.modes ?? [];
    return making && this.features().steadyHands
      ? [...modes, { mode: 'advantage', source: 'Steady Hands', situation: null }]
      : modes;
  }

  /**
   * An Enchant check against `dc`, logged; `making` an item counts Steady Hands. Asks how to
   * roll first: null when cancelled (nothing is rolled). After a failure with Soul Saver, a
   * plain d20: 11+ keeps the soul.
   */
  private async enchantCheck(
    title: string,
    dc: number,
    making: boolean,
  ): Promise<{
    outcome: RollOutcome;
    success: boolean;
    soulSaved: boolean;
    notes: string[];
  } | null> {
    const outcome = await this.roller.askD20({
      title: `${title}: Enchant check (DC ${dc})`,
      parts: this.enchantParts(),
      modes: this.craftModes('enchant', making),
    });
    if (!outcome) return null;
    const notes: string[] = [];
    const success = (outcome.total ?? 0) >= dc;
    let soulSaved = false;
    if (!success && this.features().soulSaver) {
      const saver = this.roller.rollD20({ title: 'Soul Saver', parts: [] }, { mode: 'normal' });
      soulSaved = (saver.total ?? 0) >= SOUL_SAVER_MIN;
      notes.push(
        `Soul Saver: d20 ${saver.total}, ${soulSaved ? 'the soul stays in the gem' : 'the soul is lost'}.`,
      );
    }
    return { outcome, success, soulSaved, notes };
  }

  /**
   * Reads a scroll: an Enchant check against its DC (Novice 10 ... Master 18). Success
   * casts the spell with the scroll's DC 13 / +5 and offers its hit or damage roll; failure
   * crumbles it. Either way one scroll is used up, no magicka is spent, and it's logged.
   * Sorcerers with Scroll and Ring skip the check: always a success, as a bonus action.
   * Null when the player cancels the check: the scroll is kept.
   */
  async readScroll(row: InventoryRow): Promise<RollOutcome | null> {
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
    const gains = await this.askGains(gainsOfSpells(cast, undefined, 1, this.summonTimes()));
    if (!gains) return null;
    const check = await this.checkGains(gains);
    if (check === 'cancelled') return null;
    if (check) return refusal(title, check);
    const sorcerer = view.features.some((f) => f.name === SCROLL_AND_RING);
    let success = true;
    let detail = `${SCROLL_AND_RING}: you never fail to read a scroll, and read it as a bonus action.`;
    let total: number | null = null;
    let twoDice: Pick<RollOutcome, 'twoDice'> = {};
    if (!sorcerer) {
      const check = await this.roller.askD20({
        title: `${title}: Enchant check (DC ${scroll.readDC})`,
        parts: this.enchantParts(),
        modes: this.craftModes('enchant', false),
      });
      if (!check) return null;
      if (check.twoDice) twoDice = { twoDice: check.twoDice };
      total = check.total;
      success = (check.total ?? 0) >= scroll.readDC;
      detail = `Enchant check: ${check.detail} against DC ${scroll.readDC}`;
    }

    const names = cast.map((s) => s.name).join(' and ');
    const problem = await this.store.commitInventory(
      this.withGains(
        readScroll(entry, row.docs, success, names, this.characterName(), sorcerer),
        success ? gains : [],
      ),
    );
    if (problem) return refusal(title, problem);

    if (!success) {
      return {
        title,
        headline: { text: 'Failure – the scroll crumbles', tone: 'failure' },
        total,
        ...twoDice,
        detail,
        critical: false,
        autoMiss: false,
        note: 'The scroll crumbles to nothing; the spell is lost.',
        followUps: [],
      };
    }
    const notes = cast.map((s) => {
      const numbers = scrollCast(s, scroll);
      return numbers.saveDC !== null
        ? ` Targets make ${aSave(s.save!)} against DC ${numbers.saveDC} (${s.name}).`
        : '';
    });
    // What the spell does, at the scroll's strength (a homemade scroll's bound dice).
    const effects = (scrollDetails(entry, spellsById)?.spells ?? []).map(
      (s) => ` ${s.name}: ${s.facts.join(' · ')}. ${s.description}`,
    );
    return {
      title,
      headline: sorcerer
        ? { text: 'Success (bonus action, no check)', tone: 'success' }
        : { text: `Success – you cast ${names}`, tone: 'success' },
      total,
      ...twoDice,
      detail,
      critical: false,
      autoMiss: false,
      note:
        `${names} ${cast.length > 1 ? 'are' : 'is'} cast (no magicka spent).` +
        notes.join('') +
        effects.join(''),
      followUps: cast.flatMap((s) => {
        const numbers = scrollCast(s, scroll);
        const healing = spellHealing(s);
        return [
          ...this.roller.spellFollowUps(s.name, numbers.hitParts, numbers.damage),
          ...(healing ? [this.roller.healingFollowUp(s.name, healing)] : []),
        ];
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
    const checked = await this.enchantCheck(`Recharge ${target.name}`, RECHARGE_DC, false);
    if (!checked) return null;
    const { outcome: check, success, soulSaved, notes } = checked;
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
   * (advantage with Steady Hands), and one batch with the made item, the item or parchment, the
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
      (r) => r.entry && r.quantity > 0 && enchantableProblem(r.entry) === null,
    );
    if (!rows.length) {
      return refusal(
        title,
        'You have nothing to enchant: an unenchanted weapon, armor, clothing, or Blank Parchment',
      );
    }
    const known = view.spells.map((s) => s.spell);
    const knownIds = new Set(known.map((s) => s.id));
    const maker = this.maker();
    const features = this.features();
    // Master Artificer (Enchanter 19), once per long rest: a spell you don't know, Expert or
    // lower, from a scroll you carry (the scroll is used up).
    const artificer = view.features.find((f) => f.id === 'master-artificer');
    const fromScrolls =
      features.masterArtificer && artificer?.uses && artificer.uses.left > 0
        ? this.scrollSpells(knownIds)
        : [];
    const spells = [...known, ...fromScrolls.map((s) => s.spell)];
    if (!spells.length) return refusal(title, 'You know no spells to bind');

    const base = { gem, gemDoc, maker, features };
    const plan = await this.enchantDialog.open({
      gemName: gemRow.name,
      soul: gemDoc.soul,
      rows,
      spells,
      scrollSpellIds: fromScrolls.map((s) => s.spell.id),
      base,
      checkBonus: this.enchantParts().reduce((sum, p) => sum + p.value, 0),
    });
    if (!plan) return null;
    const row = rows.find((r) => r.key === plan.rowKey);
    if (!row?.entry) return refusal(title, 'That item is gone');
    const unknown = plan.spells.filter((c) => !knownIds.has(c.spellId));
    if (unknown.length > 1) {
      return refusal(title, 'Master Artificer binds one spell from a scroll at a time');
    }
    const scroll = unknown.length
      ? fromScrolls.find((s) => s.spell.id === unknown[0].spellId)
      : undefined;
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
    const check = await this.enchantCheck(plan.name, preview.dc, true);
    if (!check) return null;
    let result = enchantResult(
      input,
      { success: check.success, soulSaved: check.soulSaved },
      this.characterName(),
    );
    // A spell bound from a scroll: the scroll and Master Artificer's use go in the same batch
    // (only on a success; a failure breaks the gem only).
    const state = this.store.state();
    if (scroll && artificer && state && check.success && 'commit' in result) {
      const taken = takeFrom(scroll.row.docs, 1);
      result = {
        commit: {
          ...result.commit,
          update: [...(result.commit.update ?? []), ...(taken.update ?? [])],
          remove: [...(result.commit.remove ?? []), ...(taken.remove ?? [])],
          state: {
            ...state,
            powerUses: {
              ...state.powerUses,
              [artificer.key]: (state.powerUses[artificer.key] ?? 0) + 1,
            },
          },
          log: {
            ...result.commit.log,
            text: `${result.commit.log.text}; Master Artificer: ${scroll.spell.name} bound from ${scroll.row.name} (used up)`.slice(
              0,
              500,
            ),
          },
        },
      };
    }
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

  // ---------------------------------------------------------------- potions and ingredients

  /** Drinks potions (a bonus action each): the result lists their effects to apply. */
  async drink(row: InventoryRow, count = 1): Promise<RollOutcome | null> {
    const entry = row.entry;
    const title = `Drink ${countedName(count, row.name)}`;
    if (!entry) return refusal(title, 'This item is still loading');
    const gains = await this.askCure(gainsOfPotion(entry));
    if (!gains) return null;
    const cured = curedNames(this.store.state()?.effects ?? [], gains);
    const problem = await this.store.commitInventory(
      this.withGains(useItem(entry, row.docs, this.characterName(), count), gains),
    );
    if (problem) return refusal(title, problem);
    const effects = entry.potion?.effects.length
      ? potionEffectsText(entry.potion.effects)
      : (entry.description ?? '');
    return {
      title,
      total: null,
      detail: effects || 'Drunk.',
      critical: false,
      autoMiss: false,
      note: [
        count > 1
          ? `${count} potions, a bonus action each. Apply the effects ${count} times (Restore, Fortify, conditions...).`
          : `A bonus action. Apply ${cured.length ? 'any other effects' : 'the effects'} yourself (Restore, Fortify, conditions...).`,
        ...this.curedNote(cured),
        ...(gains.some((g) => g.kind === 'regen')
          ? ['"Regain" by Fatigue counts the extra fatigue by itself.']
          : []),
        ...(gains.some((g) => g.kind === 'feather' || g.kind === 'burden')
          ? ['Feather and Burden are added to your load by themselves.']
          : []),
        ...this.drinkNotes(),
      ].join(' '),
      followUps: [],
    };
  }

  /** Feature reminders for drinking (Potent Draughts: + Prof to each restore). */
  private drinkNotes(): string[] {
    const view = this.store.view();
    if (!view) return [];
    const bonus = view.potionBonus;
    return [
      ...(bonus
        ? [
            `${bonus.label}: each Restore Health, Magicka or Fatigue effect restores ${bonus.value} more.`,
          ]
        : []),
      ...view.featureNotes.item,
    ];
  }

  /**
   * Eats ingredients (a bonus action each): the first effect works at Bargain strength and
   * is learned.
   */
  async eat(row: InventoryRow, count = 1): Promise<RollOutcome | null> {
    const entry = row.entry;
    const title = `Eat ${countedName(count, row.name)}`;
    const table = this.store.potionTable();
    const learned = this.store.state()?.learnedIngredientEffects ?? {};
    if (!entry || !table) return refusal(title, 'The item details are still loading');
    const { result, effect } = eatIngredient(
      entry,
      row.docs,
      learned,
      table,
      this.characterName(),
      count,
    );
    const gains = await this.askCure(effect ? gainsOfEating(effect, entry.name) : []);
    if (!gains) return null;
    const cured = curedNames(this.store.state()?.effects ?? [], gains);
    const problem = await this.store.commitInventory(this.withGains(result, gains));
    if (problem || !effect) return refusal(title, problem ?? 'Nothing to eat');
    return {
      title,
      total: null,
      detail: `${potionEffectText(effect)}${effect.harmful ? ' (harmful)' : ''}.`,
      critical: false,
      autoMiss: false,
      note: `${count > 1 ? `${count} eaten, a bonus action each` : 'A bonus action'}. You now know ${row.name}'s first effect: ${effect.effect}. ${cured.length ? this.curedNote(cured)[0] : gains.some((g) => g.kind !== 'cure') ? 'It is added to your load.' : `Apply it ${count > 1 ? `${count} times` : 'yourself'}.`}`,
      followUps: [],
    };
  }

  /** Why the Brew button is disabled, or null. */
  brewProblem(): string | null {
    const NO_MORTAR = 'You need a Mortar and Pestle to brew';
    const loading = 'The item details are still loading';
    if (this.store.inventoryState() !== 'ready') return loading;
    const catalog = this.store.catalogState();
    // items.json is only loaded for a bag that holds something from it, such as a mortar.
    if (catalog === 'base') return NO_MORTAR;
    if (catalog === 'error') return "The item details couldn't be loaded";
    if (catalog !== 'full' || !this.store.potionTable()) return loading;
    if (!this.apparatus().mortar) return NO_MORTAR;
    return null;
  }

  /** The best grade owned of each apparatus. */
  private apparatus() {
    const rows = inventoryRows(this.store.items(), this.store.catalog());
    return bestApparatus(rows.map((r) => r.entry?.apparatus ?? null));
  }

  /**
   * Brews a potion: the dialog picks 2-4 ingredients; with no shared effect the brew fails
   * without a roll; otherwise the Alchemy check (twice with Steady Hands) sets the quality.
   * One of each ingredient goes either way. Returns null when the player cancels.
   */
  async brew(): Promise<RollOutcome | null> {
    const title = 'Brew a potion';
    const view = this.store.view();
    const table = this.store.potionTable();
    const learned = this.store.state()?.learnedIngredientEffects ?? {};
    const blocked = this.brewProblem();
    if (!view || !table) return refusal(title, 'The sheet is still loading');
    if (blocked) return refusal(title, blocked);
    if (view.actProblem) return refusal(title, view.actProblem);

    const rows = inventoryRows(this.store.items(), this.store.catalog()).filter(
      (r) => r.entry?.ingredientEffects && r.quantity > 0,
    );
    if (rows.length < 2) return refusal(title, 'You need at least 2 different ingredients');
    const apparatus = this.apparatus();
    const owned = new Map(
      inventoryRows(this.store.items(), this.store.catalog()).flatMap((r) => {
        const a = r.entry?.apparatus;
        return a && apparatus[a.kind]?.rank === a.rank ? [[a.kind, r.name] as const] : [];
      }),
    );
    const mortar = apparatus.mortar!;
    const parts = [
      ...view.alchemy.checkParts,
      ...(mortar.bonus ? [{ label: 'Mortar and Pestle', value: mortar.bonus }] : []),
    ];
    const known = (entry: CatalogEntry) =>
      knownEffects(entry.id, entry.ingredientEffects ?? [], view.alchemy.knownCount, learned);

    const keys = await this.brewDialog.open({
      options: rows.map((r) => ({
        key: r.key,
        name: r.name,
        quantity: r.quantity,
        known: known(r.entry!),
      })),
      apparatus: APPARATUS_KINDS.map((kind) => {
        const a = apparatus[kind];
        return a
          ? `${owned.get(kind) ?? APPARATUS_NAME[kind]}: ${apparatusText(a)}`
          : `No ${APPARATUS_NAME[kind]}`;
      }),
      checkBonus: parts.reduce((sum, p) => sum + p.value, 0),
      proficient: view.alchemy.proficient,
    });
    if (!keys) return null;

    const now = inventoryRows(this.store.items(), this.store.catalog());
    const picked: BrewIngredient[] = keys.flatMap((k) => {
      const r = now.find((x) => x.key === k);
      return r?.entry ? [{ entry: r.entry, docs: r.docs }] : [];
    });
    const shared = sharedEffects(
      picked.map((p) => ({ id: p.entry.id, effects: p.entry.ingredientEffects ?? [] })),
    );
    const base = { picked, learned, characterName: this.characterName() };

    if (!shared.length) {
      const failure = 'No effect is shared by two of the ingredients: the brew fails.';
      const result = brewResult({ ...base, potion: null, failure, rolled: false });
      const problem = await this.store.commitInventory(result);
      if (problem) return refusal(title, problem);
      return {
        title,
        total: null,
        detail: `${failure} No roll is made, and the ingredients are lost.`,
        critical: false,
        autoMiss: false,
        note: null,
        followUps: [],
      };
    }

    const check = await this.roller.askD20({
      title: `${title}: Alchemy check`,
      parts,
      modes: this.craftModes('alchemy', true),
    });
    // Cancelled: the ingredients are kept.
    if (!check) return null;
    const quality = brewQuality(check.total ?? 0, view.alchemy.proficient);
    const potion = quality ? brewPotion({ shared, quality, apparatus, table }) : null;
    const failure = quality ? null : `Alchemy check ${check.total}: 9 or less fails.`;
    const result = brewResult({ ...base, potion, failure, rolled: true });
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    const made = 'commit' in result ? result.commit.create?.[0] : undefined;
    const outcome =
      potion && made
        ? `'${made.customName}' (${potion.quality}${potion.poison ? ' poison' : ''}): ${potionEffectsText(potion.effects)}.${potion.poison ? ' It can coat a melee weapon.' : potion.effects.some((e) => e.harmful) ? ' It has harmful side effects: it can be drunk, not put on a blade.' : ''} Rename it in your inventory.`
        : 'The brew fails: the ingredients are lost.';
    return {
      ...check,
      title,
      detail: `Alchemy check: ${check.detail}`,
      note: outcome,
      followUps: [],
    };
  }

  /** Renames a brewed potion. */
  rename(row: InventoryRow, name: string): Promise<string | null> {
    return this.store.commitInventory(
      renameBrew(row.docs[0], row.name, name, this.characterName()),
    );
  }

  // ---------------------------------------------------------------- poisons on weapons

  /** Why Apply is disabled for this row, or null (only poisons coat a blade). */
  coatBlocked(row: InventoryRow): string | null {
    const info = row.entry?.potion;
    if (!info || !row.entry) return 'This item is still loading';
    return coatProblem({ name: row.entry.name, ...info });
  }

  private poisoner(): boolean {
    return this.store.view()?.features.some((f) => f.name === POISONER) ?? false;
  }

  /**
   * Coats an equipped melee weapon with a poison (an action, a bonus action with
   * Poisoner): pick the weapon; coating a weapon that already has a poison asks first.
   */
  async coat(row: InventoryRow): Promise<RollOutcome | null> {
    const entry = row.entry;
    const title = `Apply ${row.name}`;
    const view = this.store.view();
    const state = this.store.state();
    if (!entry?.potion || !view || !state) return refusal(title, 'The sheet is still loading');
    const blocked = this.coatBlocked(row);
    if (blocked) return refusal(title, blocked);
    if (view.actProblem) return refusal(title, view.actProblem);
    const weapons = view.attacks.filter((a) => a.coatable);
    if (!weapons.length) return refusal(title, 'Equip a melee weapon to coat it');

    const poisoner = this.poisoner();
    const coat = coating({ name: entry.name, ...entry.potion }, poisoner, view.proficiencyBonus);
    const key = await this.coatDialog.pick({
      poisonName: row.name,
      summary: `Endurance save DC ${coat.dc}${poisoner ? ' (Poisoner)' : ''}; coating takes ${coatAction(poisoner)}`,
      options: weapons.map((w) => ({
        key: w.itemId,
        label: w.poison ? `${w.weapon.name} (replaces ${w.poison.name})` : w.weapon.name,
      })),
    });
    if (!key) return null;
    const weapon = weapons.find((w) => w.itemId === key)!;
    const old = this.store.state()?.weaponPoisons[key];
    if (old) {
      const ok = await this.confirm.ask({
        title: `Replace ${old.name}?`,
        message: `${weapon.weapon.name} already carries ${old.name}. Coating it again wipes that poison off.`,
        confirmLabel: 'Replace',
      });
      if (!ok) return null;
    }
    const result = coatWeaponResult({
      potion: entry,
      potionDocs: row.docs,
      weaponId: key,
      weaponName: weapon.weapon.name,
      coat,
      poisons: this.store.state()?.weaponPoisons ?? {},
      poisoner,
      characterName: this.characterName(),
    });
    const problem = await this.store.commitInventory(result);
    if (problem) return refusal(title, problem);
    return {
      title,
      total: null,
      detail: `${weapon.weapon.name} is coated with ${coat.name} (DC ${coat.dc}).`,
      critical: false,
      autoMiss: false,
      note: `Took ${coatAction(poisoner)}. On the next hit: ${potionEffectsText(coat.effects)}. It lasts ${POISON_ROUNDS} rounds; wipe it when they pass.`,
      followUps: [],
    };
  }

  /** Wipes the poison off a weapon. */
  wipe(attack: AttackView): Promise<string | null> {
    return this.store.commitInventory(
      wipePoison(
        attack.itemId,
        attack.weapon.name,
        this.store.state()?.weaponPoisons ?? {},
        this.characterName(),
      ),
    );
  }

  // ---------------------------------------------------------------- durability

  /**
   * Lowers a weapon's, armor piece's or shield's durability (Armor Eater, Disintegrate...):
   * the dialog picks the amount. At 0 it breaks and is unequipped in the same batch. Returns
   * the problem to show, or null (also when cancelled).
   */
  async damage(row: InventoryRow): Promise<string | null> {
    const entry = row.entry;
    const repair = this.store.view()?.repair;
    if (!entry || !repair || !row.durability) return 'This item is still loading';
    const picked = await this.damageDialog.pick({
      name: row.name,
      current: row.durability.current,
      full: row.durability.full,
      eater: entry.weapon ? 'Weapon Eater' : 'Armor Eater',
      equipped: row.equipped,
      floor: floorFor(entry, repair),
    });
    if (!picked) return null;
    return this.store.commitInventory(
      damageItem({
        entry,
        item: row.docs[0],
        ...picked,
        repair: this.store.view()?.repair ?? repair,
        poisons: this.store.state()?.weaponPoisons ?? {},
        characterName: this.characterName(),
      }),
    );
  }

  /** The damaged items, and the repair tools, as inventory rows. */
  private repairRows(): { items: InventoryRow[]; tools: InventoryRow[] } {
    const rows = inventoryRows(this.store.items(), this.store.catalog());
    return {
      items: rows.filter((r) => repairProblem(r.entry, r.docs[0]) === null),
      tools: rows.filter((r) => r.entry?.repairTool && r.toolUses),
    };
  }

  /** Why Repair… can't be used from this row (a damaged item or a repair tool), or null. */
  repairBlocked(): string | null {
    const { items, tools } = this.repairRows();
    if (!tools.length) return 'You need a repair tool (prongs or an armorer’s hammer)';
    if (!items.length) return 'None of your gear is damaged';
    return this.store.view()?.actProblem ?? null;
  }

  /**
   * Repairs a damaged item with a repair tool: pick both (the row it was opened from is
   * picked), then the Armorer check; check × the tool's multiplier comes back, and the tool
   * loses one use either way. Null when the player cancels (nothing is spent).
   */
  async repair(row: InventoryRow): Promise<RollOutcome | null> {
    const title = 'Repair';
    const blocked = this.repairBlocked();
    if (blocked) return refusal(title, blocked);
    const { items, tools } = this.repairRows();
    const view = this.store.view();
    const armorer = view?.skills.find((s) => s.skill.id === 'armorer');
    if (!view || !armorer) return refusal(title, 'The sheet is still loading');
    const { bonusAction, neverFails, freeOnShortRest } = view.repair;
    const choice = await this.repairDialog.pick({
      items: items.map((r) => ({
        key: r.key,
        label: `${r.name}: ${r.durability!.broken ? 'broken, ' : ''}${r.durability!.current} / ${r.durability!.full}`,
      })),
      tools: tools.map((r) => ({
        key: r.key,
        label: `× ${r.entry!.repairTool!.multiplier}, ${r.toolUses!.left} of ${r.toolUses!.max} uses: ${r.name}`,
      })),
      item: items.some((r) => r.key === row.key) ? row.key : null,
      tool: tools.some((r) => r.key === row.key) ? row.key : null,
      action: bonusAction ? `A bonus action (${bonusAction})` : 'An action',
      neverFails,
      shortRest: freeOnShortRest,
    });
    const target = items.find((r) => r.key === choice?.item);
    const tool = tools.find((r) => r.key === choice?.tool);
    if (!choice || !target || !tool) return null;

    const check = await this.roller.askD20({
      title: `Repair ${target.name}: Armorer check`,
      parts: armorer.parts,
      modes: armorer.modes,
      floor: armorer.floor,
    });
    if (!check) return null;
    const result = repairItem({
      entry: target.entry!,
      item: target.docs[0],
      tool: tool.entry!,
      toolDoc: tool.docs[0],
      check: check.total ?? 0,
      shortRest: choice.shortRest,
      repair: view.repair,
      characterName: this.characterName(),
    });
    const problem = await this.store.commitInventory(result);
    if (problem || 'problem' in result) return refusal(`Repair ${target.name}`, problem ?? '');
    return {
      ...check,
      title: `Repair ${target.name}`,
      headline: result.restored
        ? { text: `Success – ${result.restored} durability restored`, tone: 'success' }
        : { text: 'Failure – nothing is restored', tone: 'failure' },
      detail: `Armorer check: ${check.detail}`,
      note: `${result.commit.log.text}.`,
      followUps: [],
    };
  }

  /**
   * "Pick a lock" and "Disarm a trap" with this row's tool: the optional DC, the Security check
   * (+ the tool's bonus), then a use off the tool. Without a DC, Light Fingers asks whether it
   * worked. The Skeleton Key opens the lock with no roll. Null when cancelled (nothing spent).
   */
  async useThiefTool(row: InventoryRow): Promise<RollOutcome | null> {
    const entry = row.entry;
    const job = thiefJob(entry);
    const title = job === 'trap' ? 'Disarm a trap' : 'Pick a lock';
    const view = this.store.view();
    const security = view?.skills.find((s) => s.skill.id === 'security');
    if (!entry?.pick || !job || !view || !security || !row.toolUses)
      return refusal(title, 'The sheet is still loading');
    if (view.actProblem) return refusal(title, view.actProblem);
    const uses = `${row.toolUses.left} of ${row.toolUses.max} uses left`;
    const write = async (outcome: ThiefOutcome, total: number | null, dc: number | null) => {
      const result = thiefResult({
        entry,
        doc: row.docs[0],
        job,
        outcome,
        total,
        dc,
        keepsUse: light && outcome.success === true && !entry.pick!.always,
        characterName: this.characterName(),
      });
      return { result, problem: await this.store.commitInventory({ commit: result.commit }) };
    };
    const light = view.features.some((f) => f.key === LIGHT_FINGERS);

    if (entry.pick.always) {
      const ok = await this.confirm.ask({
        title: `Open the lock with ${row.name}?`,
        message: `It always succeeds, with no roll, and spends one use (${uses}). It doesn't work on a lock that can't be picked at all: ask the DM first.`,
        confirmLabel: 'Open the lock',
      });
      if (!ok) return null;
      const { result, problem } = await write({ success: true, goesOff: false }, null, null);
      if (problem) return refusal(title, problem);
      return {
        title,
        total: null,
        detail: `${result.commit.log.text}.`,
        critical: false,
        autoMiss: false,
        note: null,
        followUps: [],
        headline: result.headline,
      };
    }

    const choice = await this.thiefDialog.ask({
      job,
      tool: `${row.name}, ${formatBonus(entry.pick.bonus)}, ${uses}`,
      action: light ? 'A bonus action (Light Fingers)' : 'An action',
      keepsUse: light,
    });
    if (!choice) return null;
    const check = await this.roller.askD20({
      title: `${title}: Security check`,
      parts: [...security.parts, { label: row.name, value: entry.pick.bonus }],
      modes: security.modes,
      floor: security.floor,
    });
    if (!check) return null;
    const total = check.total ?? 0;
    let outcome = thiefOutcome(job, total, choice.dc);
    if (outcome.success === null && light) {
      // Only a failure spends a use, and only the DM knows.
      const answer = await this.confirm.choose({
        title: `You rolled ${total}. Did it work?`,
        message: 'Tell the DM your roll. A success spends no use of the tool (Light Fingers).',
        cancelLabel: 'It failed',
        choices: [{ id: 'worked', label: 'It worked', style: 'primary' }],
      });
      outcome = { success: answer === 'worked', goesOff: false };
    }
    const { result, problem } = await write(outcome, total, choice.dc);
    if (problem) return refusal(title, problem);
    return {
      ...check,
      title,
      headline: result.headline,
      detail: `Security check: ${check.detail}`,
      note: `${result.commit.log.text}.`,
      followUps: [],
    };
  }

  /** What a smith asks to restore this row's item to full; null when not damaged. */
  smithCost(row: InventoryRow): number | null {
    return smithPrice(row.entry, row.docs[0], this.priceOf(row));
  }

  /** Why the smith can't be paid, or null. */
  smithBlocked(row: InventoryRow): string | null {
    const cost = this.smithCost(row);
    const gold = this.store.state()?.gold ?? 0;
    return cost !== null && cost > gold ? `Not enough gold: costs ${cost}, you have ${gold}` : null;
  }

  /** Pays a smith (after asking): the item is back to full and the gold is gone, in one batch. */
  async paySmith(row: InventoryRow): Promise<string | null> {
    if (!row.entry) return 'This item is still loading';
    const blocked = this.smithBlocked(row);
    if (blocked) return blocked;
    const cost = this.smithCost(row);
    const ok = await this.confirm.ask({
      title: `Pay a smith for ${row.name}?`,
      message: `${cost} gold restores it to full durability (${row.durability?.full}).`,
      confirmLabel: `Pay ${cost} gold`,
    });
    if (!ok) return null;
    return this.store.commitInventory(
      paySmith({
        entry: row.entry,
        item: row.docs[0],
        price: this.priceOf(row),
        gold: this.store.state()?.gold ?? 0,
        characterName: this.characterName(),
      }),
    );
  }

  // ---------------------------------------------------------------- a hit

  /**
   * Uses one arrow, bolt or thrown weapon for an attack roll, hit or miss, with a power
   * attack's fatigue in the same batch. Called after the roll's choice (cancelling uses
   * nothing) and before the dice. Returns why it can't be, or null.
   */
  async shoot(
    attack: AttackView,
    ammo: PickedAmmo | null,
    power: { state: SheetState; log: LogLine } | null = null,
  ): Promise<string | null> {
    const shot = shoot({
      attack,
      ammo,
      items: this.store.items(),
      characterName: this.characterName(),
    });
    if (!shot) return power && this.store.apply(power);
    if ('problem' in shot || !power) return this.store.commitInventory(shot);
    const detail = [power.log.detail, shot.commit.log.text].filter(Boolean).join('; ');
    return this.store.commitInventory({
      commit: { ...shot.commit, state: power.state, log: { ...power.log, detail } },
    });
  }

  /** "Pick up": asks how many of the used pieces came back; the rest are lost. */
  async pickUp(row: InventoryRow): Promise<string | null> {
    const count = await this.quantity.pick({
      title: `Pick up ${row.name}`,
      min: 0,
      max: row.shot,
      start: row.shot,
      confirmLabel: 'Pick up',
      hint: `You used ${row.shot} since the last pickup. The ones you don't pick up are lost.`,
      result: (n) => ({ text: n < row.shot ? `${row.shot - n} lost` : 'All of them' }),
    });
    if (count === null) return null;
    return this.store.commitInventory(pickUp(row, count, this.characterName()));
  }

  /**
   * Rolls a weapon's damage after a hit: a Strikes enchantment (on the weapon, or on the
   * enchanted ammunition fired, `ammo`) spends one use and rolls its dice with the
   * weapon's (an enchanted piece that hit is gone; ordinary ones aren't touched here), and a poison on the weapon is spent (the target's save in the note). Both are
   * written in one batch with the log line. Without a use left the weapon hits normally.
   */
  async weaponDamage(
    attack: AttackView,
    ammo: PickedAmmo | null,
    critical: boolean,
    extras: {
      powerAttack?: boolean;
      optionKeys?: readonly string[];
      /** Overcharge Item: the strike spends one extra use for dice twice or DC +2. */
      overcharge?: OverchargeChoice | null;
    } = {},
  ): Promise<RollOutcome> {
    const name = attack.weapon.name;
    const powerAttack = extras.powerAttack && !attack.fixedDamage;
    // A power attack (paid when it was made) adds one weapon damage die.
    const { dice, parts } = attack.damage;
    // An unarmed strike without a die (1 + mod) has no die to add: 1 more damage.
    const noDie = dice.count === 0;
    const extra = noDie ? { label: 'Power attack', value: critical ? 2 : 1 } : null;
    const weaponOption: DamageOption = {
      label: powerAttack ? `${name} (power attack, ${noDie ? '+1' : '+1 die'})` : name,
      formula: !powerAttack
        ? attack.damage
        : extra
          ? { ...attack.damage, parts: [...parts, extra] }
          : { ...attack.damage, dice: { ...dice, count: dice.count + 1 } },
      onHit: true,
    };
    // Feature dice (Berserk +1d6) roll with the weapon and double on a critical.
    const featureOptions: DamageOption[] = attack.extraDamage.map((d) => ({
      label: d.label,
      formula: d.formula,
      onHit: true,
    }));
    // Brutal Critical: one extra weapon die on a critical, not doubled itself.
    if (critical && attack.critExtraDie) {
      featureOptions.push({
        label: `${attack.critExtraDie} (+1 die)`,
        formula: { dice: { ...attack.damage.dice, count: 1, modifier: 0 }, parts: [] },
        onHit: true,
        noDouble: true,
      });
    }
    // Damage options picked for this hit (Charged Steel, Holy Strike, Feint): uses and costs.
    const state = this.store.state();
    const view = this.store.view();
    const keys = attack.fixedDamage ? [] : (extras.optionKeys ?? []);
    const picked =
      keys.length && state && view ? spendDamageOptions(state, view, attack, keys) : null;
    if (picked && 'problem' in picked) return refusal(`${name} damage`, picked.problem);
    const pickedOptions: DamageOption[] = (picked?.options ?? []).map((o) => ({
      label: o.label,
      formula: o.formula,
      onHit: true,
    }));
    // Picked options without dice (Stunning Strike): their effect and DC go in the notes.
    const effectNotes = attack.damageOptions
      .filter((o) => keys.includes(o.key) && !o.dice)
      .flatMap((o) => [
        o.dc ? `${o.label}. ${dcSentence(o.dc)}.` : `${o.label}.`,
        ...(o.also
          ? [
              `${o.also.name}: on a failed save also ${o.also.label}, without its cost.` +
                (o.also.dc ? ` ${dcSentence(o.also.dc)}.` : ''),
            ]
          : []),
      ]);
    const special = notNormalText(attack, ammo?.entry ?? null);
    const damageNotes = [
      ...effectNotes,
      ...(view?.featureNotes.damage ?? []),
      ...(special ? [`${special}.`] : []),
      ...(attack.fixedDamage ? [`${ammo!.entry.name} always deals 1 damage in all.`] : []),
    ];
    const doc = this.store.items().find((i) => i.id === attack.itemId);
    const catalog = this.store.catalog();
    let source: Parameters<typeof hitSpend>[0]['strike'] = null;
    const strike = attack.ammoKind ? strikeOf(ammo?.entry) : attack.strike;
    const entry = attack.ammoKind ? ammo?.entry : doc && entryOf(doc, catalog);
    if (strike && entry) {
      const docs = strike.consumesPiece
        ? pieceDocs(attack, ammo?.key ?? null, this.store.items())
        : doc && [doc];
      source = { entry, docs: docs ?? [], strike };
    }
    const poison = state?.weaponPoisons[attack.itemId] ?? null;
    if (!source && !poison) {
      if (picked) {
        const problem = this.store.apply({ state: picked.state, log: picked.log });
        if (problem) return refusal(`${name} damage`, problem);
      }
      return this.roller.rollDamageGroup(
        name,
        [weaponOption, ...featureOptions, ...pickedOptions],
        critical,
        damageNotes,
      );
    }

    const spend = hitSpend({
      characterName: this.characterName(),
      weaponName: name,
      weaponId: attack.itemId,
      strike: source,
      poisons: this.store.state()?.weaponPoisons ?? {},
      overcharge: this.canOvercharge() ? (extras.overcharge ?? null) : null,
    });
    // The picked options' uses and costs go out in the same batch as the strike or poison.
    const commit =
      spend.commit && picked
        ? {
            ...spend.commit,
            state: picked.state,
            log: {
              ...spend.commit.log,
              detail: [spend.commit.log.detail, picked.log.text].filter(Boolean).join('; '),
            },
          }
        : spend.commit;
    let problem = commit ? await this.store.commitInventory({ commit }) : null;
    if (!commit && picked) problem = this.store.apply({ state: picked.state, log: picked.log });
    const options: DamageOption[] = [
      weaponOption,
      ...featureOptions,
      ...(problem ? [] : pickedOptions),
    ];
    const notes: string[] = [...damageNotes];
    const followUps: FollowUp[] = [];
    if (problem) {
      notes.push(`Couldn't spend the enchantment or poison (${problem}): the weapon hits alone.`);
    } else {
      if (source && spend.strikeApplies) {
        // Overcharged for dice twice: the strike's dice count doubles (a critical doubles
        // it again); for DC +2 the raised DC is in the notes.
        const twice = spend.overcharged === 'dice';
        options.push(
          ...source.strike.rolls.map((r) => ({
            label: `${source!.entry.name} strike ${r.label}${twice ? ', rolled twice (Overcharge)' : ''}`,
            formula: twice ? diceTwice(r.formula) : r.formula,
            onHit: true,
          })),
        );
        notes.push(`Strike (${source.entry.name}): ${source.strike.text}`);
        if (spend.overcharged) {
          const dc = strikeDC(source.entry);
          notes.push(
            spend.overcharged === 'dc' && dc !== null
              ? `Overcharged: save DC ${overchargedDC(dc, 'dc')} (${dc} + ${OVERCHARGE_DC_BONUS}).`
              : `Overcharged: ${overchargeText(spend.overcharged, dc)}.`,
          );
        }
      }
      if (spend.overchargeNote) notes.push(`${spend.overchargeNote}.`);
      if (spend.strikeNote) notes.push(`${spend.strikeNote}: the weapon hits normally.`);
      if (poison) {
        notes.push(poisonHitText(poison));
        // The poison's own damage: only on a failed save, never doubled on a critical.
        for (const d of poisonDamage(poison)) {
          followUps.push({
            label: `Roll poison damage: ${d.label} (only if the save fails)`,
            run: () =>
              this.roller.rollDamage(`${name} poison`, {
                label: d.label,
                formula: d.formula,
                onHit: false,
              }),
          });
        }
      }
    }
    return this.roller.rollDamageGroup(name, options, critical, notes, followUps);
  }
}
