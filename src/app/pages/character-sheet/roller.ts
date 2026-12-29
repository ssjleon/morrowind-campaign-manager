import type { SaveQuestion } from './control-actions';
import { SpellDamageView } from './logic/derive';
import { damageLabel } from './logic/spell-text';
import { reportWriteError } from '../../core/firestore-errors';
import { inject, Injectable } from '@angular/core';
import { AttributeId, RollPart } from '../../models';
import { deathSaveRoll, gainTempHealth, restorePool } from './logic/actions';
import { EffectTools, newEffectId } from './logic/spell-effects';
import { initiativeTriggers, useFollowUp } from './logic/feature-actions';
import { D20Roll, rollD20 } from '../../rules/d20';
import { deathSaveStatus } from '../../rules/death-saves';
import { rollDie } from '../../rules/dice';
import { DamageFormula, formatDamage, parseDice, rollDamage } from '../../rules/dice-expression';
import { D20Choice, ModeSource, modeText, RollMode } from '../../rules/roll-mode';
import { formatBonus, sumParts } from '../../rules/roll-parts';
import { SpellHealing } from '../../rules/spell-rolls';
import { DICE_RANDOM } from '../../shared/dice-random';
import { RollModeDialogService } from './parts/roll-mode-dialog';
import { SheetStore } from './sheet-store';
import { DM_SET_PROBLEM } from '../../services/session-channels';

/** A damage roll that can follow a hit roll (or a cast). */
export interface DamageOption {
  /** e.g. "1d12 fire" or "1d6 poison (second round)". */
  label: string;
  formula: DamageFormula;
  /** Damage dealt on a hit: doubled dice when the hit was a critical. */
  onHit: boolean;
  /** Never doubled on a critical (Brutal Critical's extra die). */
  noDouble?: boolean;
  /**
   * Rolls it another way (a weapon with a Strikes enchantment or a poison spends them as
   * it rolls); `critical` doubles the dice.
   */
  run?: (critical: boolean) => RollOutcome | Promise<RollOutcome>;
}

/** A button offered in the result popover, e.g. "Roll damage: 1d8 + 2". */
export interface FollowUp {
  label: string;
  /** Null when the player cancelled (the roll's choice): the button stays. */
  run: () => RollOutcome | null | Promise<RollOutcome | null>;
}

/** The two d20 of a roll with advantage or disadvantage, the dropped one dimmed. */
export interface TwoDice {
  /** "Advantage (Battle Fury)". */
  label: string;
  dice: D20Roll['dice'];
}

/** What the result popover shows. */
export interface RollOutcome {
  title: string;
  /** The number rolled; null for results that aren't a roll (a cast, a refusal). */
  total: number | null;
  /** "d20 (14) + Str 3 + Prof 2 + Fatigue -1 = 18", or a plain explanation. */
  detail: string;
  critical: boolean;
  autoMiss: boolean;
  /** Extra line, e.g. where the initiative went or a spell's save DC. */
  note: string | null;
  followUps: FollowUp[];
  /** "Did it fail its save?" (taking over a creature); also shown under the header. */
  questions?: readonly SaveQuestion[];
  /** A clear verdict above the numbers: "Success – you cast Firebite" (success colour). */
  headline?: { text: string; tone: 'success' | 'failure' };
  /** Set when two d20 were rolled. */
  twoDice?: TwoDice;
  /** A refusal (e.g. "Collapsed: you can't act"): shown as an error. */
  problem?: boolean;
}

export interface D20Request {
  title: string;
  parts: RollPart[];
  /** Weapon and spell hit rolls: criticals and automatic misses. */
  hit?: boolean;
  critMin?: number;
  /** Damage to offer after the roll (not after an automatic miss). */
  damage?: DamageOption[];
  /** What gives it advantage or disadvantage: pre-selects the choice, with the reason. */
  modes?: ModeSource[];
  /** A reminder shown with the result, e.g. "You can Sneak as a bonus action". */
  note?: string | null;
  /**
   * Saves and checks offer the follow-ups of features that work on them (Indomitable:
   * reroll; Voice of the Emperor: succeed), for rolls of `attribute`.
   */
  followUpKind?: { kind: 'save' | 'check'; attribute: AttributeId | null };
  /** A d20 below the floor counts as the floor (Master Thief). */
  floor?: { value: number; label: string } | null;
  /** A DC the sheet knows (a save against a disease): says success or failure, rerolls too. */
  against?: { dc: number; success: string; failure: string; onFailure: FollowUp[] };
}

/** "Strike fire: 1d12 (7) = 7": the label without the dice, which the roll itself shows. */
export function labelled({ label, formula }: Pick<DamageOption, 'label' | 'formula'>, detail: string): string {
  const dice = formatDamage(formula);
  const rest = formula.dice.count
    ? ` ${label} `.replace(` ${dice} `, ' ').trim()
    : label === dice
      ? ''
      : label;
  return rest ? `${rest}: ${detail}` : detail;
}

/** A refusal shown in the popover instead of a roll. */
export function refusal(title: string, reason: string): RollOutcome {
  return {
    title,
    total: null,
    detail: reason,
    critical: false,
    autoMiss: false,
    note: null,
    followUps: [],
    problem: true,
  };
}

/**
 * Rolls dice for the sheet with DICE_RANDOM and writes every roll to the journal.
 * Provided by the page.
 */
@Injectable()
export class SheetRoller {
  private readonly store = inject(SheetStore);
  private readonly random = inject(DICE_RANDOM);
  private readonly modeDialog = inject(RollModeDialogService);

  /** The dice and ids for effects a spell, potion or item adds (logic/spell-effects.ts). */
  readonly effectTools: EffectTools = {
    roll: (dice) => rollDamage({ dice: parseDice(dice), parts: [] }, this.random).total,
    newId: newEffectId,
  };

  /**
   * Asks how to roll: normal, with advantage or with disadvantage (and which hint applies), and the player's own dice
   * if they want. Always before anything is paid: null means cancelled, and nothing happens.
   */
  choose(
    request: Pick<D20Request, 'title' | 'parts' | 'modes'>,
    fixedMode?: RollMode,
  ): Promise<D20Choice | null> {
    return this.modeDialog.ask({
      title: request.title,
      bonus: sumParts(request.parts),
      sources: request.modes ?? [],
      fixedMode,
    });
  }

  /** Asks how to roll, then rolls; null when cancelled. For rolls that cost nothing more. */
  async askD20(request: D20Request): Promise<RollOutcome | null> {
    const choice = await this.choose(request);
    return choice && this.rollD20(request, choice);
  }

  /** The two dice of a roll for the result, or nothing for a normal roll. */
  private twoDice(
    roll: D20Roll,
    choice: D20Choice,
    modes: readonly ModeSource[],
  ): Pick<RollOutcome, 'twoDice'> {
    if (choice.mode === 'normal') return {};
    const label = modeText(choice, modes).replace(' with ', '');
    return {
      twoDice: { label: label[0].toUpperCase() + label.slice(1), dice: roll.dice },
    };
  }

  /** Rolls with the choice the player made, and writes one journal line. */
  rollD20(request: D20Request, choice: D20Choice): RollOutcome {
    const modes = request.modes ?? [];
    const roll = rollD20(request.parts, this.random, {
      hit: request.hit,
      critMin: request.critMin,
      floor: request.floor,
      mode: choice.mode,
      dice: choice.dice,
    });
    const flagText = roll.critical
      ? ' (critical hit!)'
      : roll.autoMiss
        ? ' (natural 1: automatic miss)'
        : '';
    const { against } = request;
    const success = !against || roll.total >= against.dc;
    const verdict = against ? (success ? ', success' : ', failure') : '';
    void this.store.writeLog({
      kind: 'roll',
      text: `${request.title}${modeText(choice, modes)}: ${
        choice.mode === 'normal' ? roll.total : roll.short
      }${flagText}${verdict}`,
      detail: roll.detail,
      flag: roll.critical ? 'critical' : roll.autoMiss ? 'autoMiss' : null,
    });
    const damage = roll.autoMiss ? [] : (request.damage ?? []);
    const baseTitle = request.title.replace(/ (attack|hit roll)$/, '');
    return {
      title: request.title,
      total: roll.total,
      detail: roll.detail,
      critical: roll.critical,
      autoMiss: roll.autoMiss,
      note: request.note ?? null,
      ...this.twoDice(roll, choice, modes),
      ...(against
        ? {
            headline: {
              text: success ? against.success : against.failure,
              tone: success ? ('success' as const) : ('failure' as const),
            },
          }
        : {}),
      followUps: [
        ...(against && !success ? against.onFailure : []),
        ...damage.map((option) => {
          const critical = roll.critical && option.onHit;
          return {
            label: `Roll damage: ${option.label}${critical ? ' (critical, dice doubled)' : ''}`,
            run: () =>
              option.run ? option.run(critical) : this.rollDamage(baseTitle, option, critical),
          };
        }),
        ...this.featureFollowUps(request, choice, roll.total, roll.critical),
      ],
    };
  }

  /** Indomitable, Contingency, Voice of the Emperor... on a save or check result. */
  private featureFollowUps(
    request: D20Request,
    choice: D20Choice,
    total: number,
    critical: boolean,
  ): FollowUp[] {
    const on =
      request.followUpKind ?? (request.hit ? { kind: 'attack' as const, attribute: null } : null);
    const view = this.store.view();
    if (!on || !view) return [];
    return view.features.flatMap((f): FollowUp[] => {
      if (!f.followUp.includes(on.kind) || (f.uses && f.uses.left <= 0)) return [];
      const left = f.uses ? `, ${f.uses.left} left` : '';
      return f.results.flatMap((r): FollowUp[] => {
        if (r.type === 'reroll') {
          return [
            {
              label: `Reroll (${f.name}${left})`,
              run: async () => {
                // The same mode again; only a player rolling their own dice is asked for new ones.
                const asked = choice.dice
                  ? await this.choose(request, choice.mode)
                  : { mode: choice.mode };
                if (!asked) return null;
                const again = { ...asked, hint: choice.hint };
                const problem = this.spendFollowUp(
                  f.key,
                  `rerolled ${request.title} (was ${total})`,
                );
                return problem ? refusal(request.title, problem) : this.rollD20(request, again);
              },
            },
          ];
        }
        if (r.type === 'critical' && !critical && request.damage?.length) {
          // Silent Death: the hit becomes a critical; its damage dice are doubled.
          return [
            {
              label: `Critical hit (${f.name})`,
              run: () => {
                const problem = this.spendFollowUp(f.key, `${request.title} became a critical hit`);
                if (problem) return refusal(request.title, problem);
                const baseTitle = request.title.replace(/ (attack|hit roll)$/, '');
                return {
                  title: request.title,
                  total,
                  detail: `${f.name}: the hit is a critical hit.`,
                  critical: true,
                  autoMiss: false,
                  note: null,
                  followUps: request.damage!.map((option) => ({
                    label: `Roll damage: ${option.label} (critical, dice doubled)`,
                    run: () =>
                      option.run
                        ? option.run(option.onHit)
                        : this.rollDamage(baseTitle, option, option.onHit),
                  })),
                };
              },
            },
          ];
        }
        if (r.type === 'succeed' && (!r.attribute || r.attribute === on.attribute)) {
          return [
            {
              label: `Succeed instead (${f.name}${left})`,
              run: () => {
                const problem = this.spendFollowUp(
                  f.key,
                  `${request.title} succeeds (rolled ${total})`,
                );
                if (problem) return refusal(request.title, problem);
                return {
                  title: request.title,
                  total: null,
                  detail: `${f.name}: it succeeds whatever was rolled.`,
                  critical: false,
                  autoMiss: false,
                  note: null,
                  followUps: [],
                  headline: { text: `Success – ${f.name}`, tone: 'success' },
                };
              },
            },
          ];
        }
        return [];
      });
    });
  }

  private spendFollowUp(key: string, what: string): string | null {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return 'The sheet is still loading';
    return this.store.apply(useFollowUp(state, view, key, what));
  }

  /**
   * A roll that fails without rolling (a Strength save while Paralyzed): logged like a roll,
   * with the reason.
   */
  autoFail(title: string, reason: string): RollOutcome {
    void this.store.writeLog({
      kind: 'roll',
      text: `${title}: automatic failure`,
      detail: reason,
      flag: null,
    });
    return {
      title,
      total: null,
      detail: `Automatic failure. ${reason}.`,
      critical: false,
      autoMiss: false,
      note: null,
      followUps: [],
    };
  }

  /**
   * A death save (Basic Rules): a plain d20, no modifiers and no advantage choice. It ticks
   * the boxes (a natural 20: back with 1 Health) with one journal line.
   */
  rollDeathSave(): RollOutcome {
    const title = 'Death save';
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return refusal(title, 'The sheet is still loading');
    const d20 = rollDie(20, this.random);
    const problem = this.store.apply(deathSaveRoll(state, view, d20));
    if (problem) return refusal(title, problem);
    const saves = this.store.state()!.deathSaves;
    const status = deathSaveStatus(saves);
    const text =
      d20 === 20
        ? 'Natural 20 – back with 1 Health'
        : status === 'dead'
          ? 'Failure – Dead'
          : status === 'stable'
            ? 'Success – Stable'
            : d20 >= 10
              ? 'Success'
              : d20 === 1
                ? 'Natural 1 – two failures'
                : 'Failure';
    return {
      title,
      total: d20,
      detail: `d20 (${d20}), no modifiers`,
      critical: false,
      autoMiss: false,
      note: d20 === 20 ? null : `Successes ${saves.successes}/3, failures ${saves.failures}/3`,
      followUps: [],
      headline: { text, tone: d20 >= 10 ? 'success' : 'failure' },
    };
  }

  /** Rolls damage; `critical` doubles the dice (not the modifiers). */
  rollDamage(title: string, option: DamageOption, critical = false): RollOutcome {
    const roll = rollDamage(option.formula, this.random, critical);
    void this.store.writeLog({
      kind: 'roll',
      text: `${title} damage: ${roll.total}${critical ? ' (critical)' : ''}`,
      detail: labelled(option, roll.detail),
      flag: critical ? 'critical' : null,
    });
    return {
      title: `${title} damage (${option.label})`,
      total: roll.total,
      detail: roll.detail,
      critical,
      autoMiss: false,
      note: null,
      followUps: [],
    };
  }

  /**
   * Rolls several damage rolls as one (a weapon and its Strikes enchantment): each is rolled
   * (dice doubled on a critical), the total is their sum, and it is logged once. `noun`
   * names the total ("damage"; "effect" for an enchantment that may heal).
   */
  rollDamageGroup(
    title: string,
    options: readonly DamageOption[],
    critical: boolean,
    notes: readonly string[] = [],
    followUps: FollowUp[] = [],
    noun = 'damage',
  ): RollOutcome {
    const rolls = options.map((o) => ({
      o,
      roll: rollDamage(o.formula, this.random, critical && !o.noDouble),
    }));
    const total = rolls.reduce((sum, r) => sum + r.roll.total, 0);
    const detail = rolls.map((r) => labelled(r.o, r.roll.detail)).join(' · ');
    void this.store.writeLog({
      kind: 'roll',
      text: `${title} ${noun}: ${total}${critical ? ' (critical)' : ''}`,
      detail: [detail, ...notes].join(' ').slice(0, 500),
      flag: critical ? 'critical' : null,
    });
    return {
      title: `${title} ${noun}`,
      total,
      detail: rolls.length > 1 ? `${detail} = ${total}` : detail,
      critical,
      autoMiss: false,
      note: notes.length ? notes.join(' ') : null,
      followUps,
    };
  }

  /**
   * "Roll healing" after a cast: Health or temporary Health (Healer's Oath: + Wil mod; Saint's
   * Hands: every die at its maximum), logged, then a button that gives the caster the total.
   */
  healingFollowUp(name: string, healing: SpellHealing & { maxDice?: boolean }): FollowUp {
    const { formula, temporary, maxDice = false } = healing;
    const dice = `${formatDamage(formula)}${maxDice ? ' (dice at their maximum)' : ''}`;
    return {
      label: `Roll ${temporary ? 'temporary Health' : 'healing'}: ${dice}`,
      run: () => this.rollHealing(name, healing, maxDice),
    };
  }

  private rollHealing(
    name: string,
    { formula, temporary, self }: SpellHealing,
    maxDice: boolean,
  ): RollOutcome {
    const title = `${name} ${temporary ? 'temporary Health' : 'healing'}`;
    const roll = rollDamage(formula, maxDice ? () => 0.999999 : this.random);
    const detail = maxDice ? `${roll.detail} (Saint's Hands: dice at their maximum)` : roll.detail;
    void this.store.writeLog({
      kind: 'roll',
      text: `${title}: ${roll.total}`,
      detail,
      flag: null,
    });
    return {
      title,
      total: roll.total,
      detail,
      critical: false,
      autoMiss: false,
      note: null,
      // Someone else's Health is on their own sheet.
      followUps: self
        ? [
            {
              label: temporary ? `Take ${roll.total} temporary Health` : `Heal me ${roll.total}`,
              run: () => {
                const state = this.store.state()!;
                const problem = this.store.apply(
                  temporary
                    ? gainTempHealth(state, roll.total)
                    : restorePool(state, this.store.view()!, 'health', roll.total),
                );
                if (problem) return refusal(title, problem);
                return {
                  title,
                  total: roll.total,
                  detail: temporary
                    ? `Temporary Health ${this.store.state()!.tempHealth} (it doesn't stack: the higher one stays).`
                    : `You regain up to ${roll.total} Health.`,
                  critical: false,
                  autoMiss: false,
                  note: null,
                  followUps: [],
                };
              },
            },
          ]
        : [],
    };
  }

  /**
   * What a cast offers next: the spell attack (then its damage on a hit), or the damage
   * rolls straight away for spells without an attack roll.
   */
  spellFollowUps(
    spellName: string,
    hitParts: RollPart[] | null,
    damage: SpellDamageView[],
    critMin = 20,
    extraDie = false,
    /** More damage on a hit (Spell Strike: Sneak Attack), rolled on its own. */
    extraOnHit: DamageOption[] = [],
    /** Battle Magus: its damage without a hit roll, after a melee weapon hit. */
    autoHit: string | null = null,
  ): FollowUp[] {
    const options = damage.map((d, i): DamageOption => {
      // Overcharge: one more die on the spell's first damage roll.
      const more = extraDie && i === 0;
      const dice = more ? { ...d.formula.dice, count: d.formula.dice.count + 1 } : d.formula.dice;
      return {
        label: more ? `${damageLabel(d)} + 1 die (Overcharge)` : damageLabel(d),
        formula: { ...d.formula, dice },
        onHit: d.damage.when === 'hit',
      };
    });
    if (hitParts) {
      const onHit = options.filter((o) => o.onHit);
      const landed = (critical: boolean): FollowUp => ({
        label: `Spellstrike${critical ? ' after a critical weapon hit' : ''}: roll damage`,
        run: () =>
          this.rollDamageGroup(spellName, onHit, critical, [
            `Landed without a hit roll (${autoHit}).`,
          ]),
      });
      return [
        this.hitFollowUp({
          title: `${spellName} attack`,
          parts: hitParts,
          hit: true,
          critMin,
          damage: [...onHit, ...extraOnHit],
        }),
        ...(autoHit && onHit.length ? [landed(false), landed(true)] : []),
      ];
    }
    return options.map((o) => ({
      label: `Roll damage: ${o.label}`,
      run: () => this.rollDamage(spellName, o),
    }));
  }

  /**
   * Rolls initiative (d20 + Agility mod). In a campaign with an encounter running, the
   * result offers "Add to initiative"; otherwise the roll is only logged.
   */
  async rollInitiative(parts: RollPart[], modes: ModeSource[]): Promise<RollOutcome | null> {
    const choice = await this.choose({ title: 'Initiative', parts, modes });
    if (!choice) return null;
    const roll = rollD20(parts, this.random, choice);
    const tracker = this.store.initiative();
    const followUps: FollowUp[] = [];
    let note: string | null = null;
    if (!tracker.available) {
      note = 'Join a campaign to use the initiative order. The roll is in your journal.';
    } else if (!tracker.encounterActive()) {
      note = 'No encounter is running. The roll is in your journal.';
    } else if (!this.store.readOnly()) {
      followUps.push(this.addToInitiative(roll.total));
    }
    const reminders = this.store.view()?.featureNotes.initiative ?? [];
    // Second Breath, Living Legend: what rolling initiative gives back.
    const state = this.store.state();
    const view = this.store.view();
    const triggered = state && view ? initiativeTriggers(state, view) : null;
    if (triggered) this.store.apply({ state: triggered.state, log: triggered.log });
    const gains = triggered?.summary ?? [];
    if (reminders.length || gains.length) {
      note = [...gains, ...reminders, note].filter(Boolean).join('. ');
    }
    void this.store.writeLog({
      kind: 'initiative',
      text: `Initiative${modeText(choice, modes)}: ${
        choice.mode === 'normal' ? roll.total : roll.short
      }`,
      detail: roll.detail,
      flag: null,
    });
    return {
      title: 'Initiative',
      total: roll.total,
      detail: roll.detail,
      critical: false,
      autoMiss: false,
      note,
      ...this.twoDice(roll, choice, modes),
      followUps,
    };
  }

  /**
   * "Add to initiative (17)": adds the character to the encounter's order. Already in it:
   * says so and offers "Replace 12 with 17" (the asking). Set by the DM: refused.
   */
  private addToInitiative(value: number): FollowUp {
    return {
      label: `Add to initiative (${value})`,
      run: () => {
        const character = this.store.character();
        const tracker = this.store.initiative();
        const title = 'Initiative order';
        if (!character) return null;
        if (!tracker.encounterActive()) return refusal(title, 'The encounter has ended.');
        const plan = tracker.plan(character.id, value);
        if (plan.kind === 'dmSet') {
          return refusal(
            title,
            `The DM has set your initiative (${plan.previous}). Ask the DM if it should change.`,
          );
        }
        if (plan.kind === 'add') return this.writeInitiative(value, null);
        return {
          title,
          total: null,
          detail: `You're already in the order at ${plan.previous}.`,
          critical: false,
          autoMiss: false,
          note: null,
          followUps: [
            {
              label: `Replace ${plan.previous} with ${value}`,
              run: () => this.writeInitiative(value, plan.previous),
            },
          ],
        };
      },
    };
  }

  private async writeInitiative(value: number, previous: number | null): Promise<RollOutcome> {
    const character = this.store.character()!;
    const title = 'Initiative order';
    try {
      await this.store.initiative().addSelf(character, value);
    } catch (error) {
      if ((error as Error).message === DM_SET_PROBLEM) {
        return refusal(title, `${DM_SET_PROBLEM} Ask the DM if it should change.`);
      }
      const reason = reportWriteError('Adding to the initiative order', error);
      return refusal(title, `Couldn't add you to the initiative order: ${reason}`);
    }
    const text =
      previous === null
        ? `Added to the initiative order (${value})`
        : `Replaced initiative ${previous} with ${value} in the order`;
    void this.store.writeLog({ kind: 'initiative', text, detail: null, flag: null });
    return {
      title,
      total: null,
      detail: `${text}.`,
      critical: false,
      autoMiss: false,
      note: null,
      followUps: [],
    };
  }

  /** The follow-up to roll a hit with its bonus in the label: "Roll to hit (+6)". */
  hitFollowUp(request: D20Request): FollowUp {
    return {
      label: `Roll to hit (${formatBonus(sumParts(request.parts))})`,
      // Spell hits: the conditions and features as they are when it is rolled.
      run: () =>
        this.askD20({ ...request, modes: request.modes ?? this.store.view()?.attackModes }),
    };
  }
}
