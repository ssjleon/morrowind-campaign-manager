import { curedBy } from '../../rules/diseases';
import { summonsOf } from '../../rules/creatures';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { inject, Injectable } from '@angular/core';
import { rollDie } from '../../rules/dice';
import { parseDice, rollDamage } from '../../rules/dice-expression';
import { schoolAttribute, spellHitParts } from '../../rules/spell-rolls';
import { bonusParts, notesFor } from '../../rules/features';
import { dcSentence } from '../../rules/roll-parts';
import { DICE_RANDOM } from '../../shared/dice-random';
import { rollD20 } from '../../rules/d20';
import { modeText } from '../../rules/roll-mode';
import { AttributeId, Spell } from '../../models';
import { FeatureView } from './logic/derive';
import {
  asAction,
  diceFor,
  endFeature,
  FeatureInput,
  markVoiceReady,
  shout,
  useFeature,
} from './logic/feature-actions';
import { refusal, RollOutcome, SheetRoller } from './roller';
import { SheetStore } from './sheet-store';
import { InventoryActions } from './inventory-actions';
import { ControlActions } from './control-actions';
import { ControlRequest } from '../../rules/controlled';
import { SpellCaster } from './spell-caster';

/**
 * Uses features from the sheet: rolls their dice, applies the result through the store
 * (saved and logged), and returns what the popover shows. Provided by the page.
 */
@Injectable()
export class FeatureRunner {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly random = inject(DICE_RANDOM);
  private readonly inventory = inject(InventoryActions);
  private readonly caster = inject(SpellCaster);
  private readonly confirm = inject(ConfirmService);
  private readonly control = inject(ControlActions);

  /** Uses a power or reaction, or turns a toggle on. */
  use(
    feature: FeatureView,
    input: Omit<FeatureInput, 'rolls'> = {},
  ): RollOutcome | Promise<RollOutcome | null> {
    // Curing Touch, Saint's Path, Grand Working: a real cast, which spends the use itself.
    if (feature.results.some((r) => r.type === 'freeCast')) {
      return feature.problem
        ? refusal(feature.name, feature.problem)
        : this.caster.castFree(input.spellId ?? '', feature.key);
    }
    if (feature.results.some((r) => r.type === 'cureDisease')) {
      return this.useCure(feature, input);
    }
    if (feature.results.some((r) => r.type === 'longSummon')) {
      return this.useLongSummon(feature, input);
    }
    const request = this.controlOf(feature);
    if (request && request.dc === null) return this.useAndControl(feature, request, input);
    const save = feature.results.find((r) => r.type === 'escalatingSave');
    return save ? this.useSave(feature, save.attribute, input) : this.useNow(feature, input);
  }

  /** What a use takes over (Beast Tongue, Command the Dead), with the save's DC when it has one. */
  private controlOf(feature: FeatureView): ControlRequest | null {
    const r = feature.results.find((x) => x.type === 'control');
    if (!r) return null;
    const dc = feature.dcs[0]?.value ?? null;
    const { control, duration } = r;
    return { control, source: feature.name, dc, duration, maxLevel: null };
  }

  /** Beast Tongue: no save. The creature is picked first; the use and it are one write. */
  private async useAndControl(
    feature: FeatureView,
    request: ControlRequest,
    input: Omit<FeatureInput, 'rolls'>,
  ): Promise<RollOutcome | null> {
    if (feature.problem) return refusal(feature.name, feature.problem);
    const pick = await this.control.pick(request);
    if (!pick) return null;
    const [state, view] = [this.store.state(), this.store.view()];
    if (!state || !view) return refusal(feature.name, 'The sheet is still loading');
    const used = useFeature(state, view, feature.key, input);
    if ('problem' in used) return refusal(feature.name, used.problem);
    const taken = this.control.result(used.state, pick);
    if ('problem' in taken) return refusal(feature.name, taken.problem);
    const log = { ...used.log, text: `${used.log.text}; ${taken.log.text}` };
    const problem = this.store.apply({ state: taken.state, log });
    if (problem) return refusal(feature.name, problem);
    return this.outcome(feature, { log, summary: [`${taken.log.text}`] });
  }

  /** Cleansing Touch: which of your diseases it ends, or none (someone else, a poison). */
  private async useCure(
    feature: FeatureView,
    input: Omit<FeatureInput, 'rolls'>,
  ): Promise<RollOutcome | null> {
    if (feature.problem) return refusal(feature.name, feature.problem);
    const sick = curedBy(this.store.state()?.effects ?? [], ['common', 'blight']);
    if (!sick.length) return this.useNow(feature, input);
    const picked = await this.confirm.choose({
      title: `What does ${feature.name} end?`,
      message: 'One disease, poison or paralysis on a creature you touch.',
      choices: [
        ...sick.map((d) => ({
          id: d.id,
          label: `My ${d.source}${d.kind === 'lycanthropy' ? ' (within three days)' : ''}`,
        })),
        { id: 'other', label: 'Something else, or on someone else' },
      ],
    });
    if (!picked) return null;
    return this.useNow(feature, picked === 'other' ? input : { ...input, diseaseId: picked });
  }

  /** Master Conjurer: which summon stays, when there are more. */
  private async useLongSummon(
    feature: FeatureView,
    input: Omit<FeatureInput, 'rolls'>,
  ): Promise<RollOutcome | null> {
    if (feature.problem) return refusal(feature.name, feature.problem);
    const summons = summonsOf(this.store.state()?.effects ?? []);
    const picked =
      summons.length > 1
        ? await this.confirm.choose({
            title: 'Which creature stays for 1 hour?',
            message: 'Once per long rest, one creature you summon stays for 1 hour.',
            choices: summons.map((c) => ({ id: c.id, label: c.name })),
          })
        : summons[0]?.id;
    return picked ? this.useNow(feature, { ...input, creatureId: picked }) : null;
  }

  /**
   * Relentless Fury: a saving throw of its own. Asks how to roll before the try is counted;
   * null when cancelled.
   */
  private async useSave(
    feature: FeatureView,
    attribute: AttributeId,
    input: Omit<FeatureInput, 'rolls'>,
  ): Promise<RollOutcome | null> {
    const save = this.store.view()?.attributes.find((a) => a.id === attribute);
    if (!save) return refusal(feature.name, 'The sheet is still loading');
    const choice = await this.roller.choose({
      title: `${feature.name}: ${save.name} saving throw`,
      parts: save.save,
      modes: save.saveModes,
    });
    if (!choice) return null;
    const roll = rollD20(save.save, this.random, choice);
    const d20Text = `${roll.diceText}${modeText(choice, save.saveModes)}`;
    return this.useNow(feature, { ...input, d20Text }, roll.natural);
  }

  /** Rolls the feature's dice (`d20`: the save already rolled) and applies the result. */
  private useNow(
    feature: FeatureView,
    input: Omit<FeatureInput, 'rolls'>,
    d20?: number,
  ): RollOutcome | Promise<RollOutcome> {
    const title = feature.name;
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return refusal(title, 'The sheet is still loading');
    const rolls = diceFor(feature).map((d) =>
      d === '1d20' && d20 !== undefined
        ? d20
        : rollDamage({ dice: parseDice(d), parts: [] }, this.random).total,
    );
    const result = useFeature(state, view, feature.key, { ...input, rolls });
    if ('problem' in result) return refusal(title, result.problem);
    const outcome = this.outcome(feature, result);
    // Scroll Hoard: the scroll and the use go out in one inventory batch.
    if (feature.automated && feature.results.some((r) => r.type === 'freeScroll')) {
      return this.inventory
        .writeHoardScroll(input.spellId ?? '', result.state, result.log)
        .then((problem) => (problem ? refusal(title, problem) : outcome));
    }
    const problem = this.store.apply(asAction(result));
    if (problem) return refusal(title, problem);
    // Command the Dead: the use is spent, now the save.
    const request = this.controlOf(feature);
    return request ? { ...outcome, questions: this.control.askSaves([request]) } : outcome;
  }

  private outcome(
    feature: FeatureView,
    result: { log: { text: string }; summary: string[] },
  ): RollOutcome {
    const title = feature.name;
    return {
      title,
      total: null,
      detail: result.summary.length ? result.summary.join('. ') : result.log.text,
      critical: false,
      autoMiss: false,
      note: this.note(feature),
      followUps: this.followUps(feature),
      headline: {
        text:
          feature.kind === 'toggle' && feature.automated
            ? `${feature.name} is on`
            : result.log.text,
        tone: 'success',
      },
    };
  }

  /** Ends a toggle. */
  end(feature: FeatureView): string | null {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return 'The sheet is still loading';
    return this.store.apply(asAction(endFeature(state, view, feature.key)));
  }

  /** Rolls a toggle's roll button (North Wind's frost damage each turn). */
  rollButton(feature: { name: string }, button: { label: string; dice: string }): RollOutcome {
    return this.roller.rollDamage(feature.name, {
      label: button.label,
      formula: { dice: parseDice(button.dice), parts: [] },
      onHit: false,
    });
  }

  /**
   * Shouts with 1-3 words: the Voice starts recovering, the effect and the Voice DC show in
   * the result, which offers the effect's damage dice when it has any.
   */
  shout(shoutId: string, words: 1 | 2 | 3, keepVoice = false): RollOutcome {
    const state = this.store.state();
    const view = this.store.view();
    const found = view?.shouts.find((s) => s.shout.id === shoutId);
    const title = found?.shout.name ?? 'Shout';
    if (!state || !view) return refusal(title, 'The sheet is still loading');
    const result = shout(state, view, shoutId, words, keepVoice);
    if ('problem' in result) return refusal(title, result.problem);
    const problem = this.store.apply(asAction(result));
    if (problem) return refusal(title, problem);
    const option = found?.options.find((o) => o.words === words);
    const dice = option?.dice ?? null;
    const label = option?.bonus ? `${dice}, with ${option.bonus}` : `${dice}`;
    const notes = notesFor(view.applied, 'shout', { words });
    return {
      title,
      total: null,
      detail: result.summary.join('. '),
      critical: false,
      autoMiss: false,
      note: notes.length ? notes.join(' · ') : null,
      followUps: dice
        ? [
            {
              label: `Roll ${label}`,
              run: () =>
                this.roller.rollDamage(title, {
                  label,
                  formula: { dice: parseDice(dice), parts: [] },
                  onHit: false,
                }),
            },
          ]
        : [],
      headline: { text: result.log.text, tone: 'success' },
    };
  }

  /** The Voice is ready again (the player says its turns have passed; not after 3 words). */
  voiceReady(): string | null {
    const state = this.store.state();
    if (!state) return 'The sheet is still loading';
    return this.store.apply(markVoiceReady(state));
  }

  /** Histskin: the hit dice rolled for `count` dice. */
  rollHitDice(count: number): number[] {
    const view = this.store.view();
    const sides = view ? Number(view.hitDice.die.slice(1)) : 8;
    return Array.from({ length: count }, () => rollDie(sides, this.random));
  }

  private note(feature: FeatureView): string | null {
    const lines = [
      ...feature.dcs.map((d) => dcSentence(d)),
      ...(feature.duration && feature.kind === 'toggle'
        ? [`Lasts ${feature.duration}: press End when it is over.`]
        : []),
    ];
    return lines.length ? lines.join(' · ') : null;
  }

  /** A spell attack result (Star-Curse) offers its hit roll, then its damage on a hit. */
  private followUps(feature: FeatureView) {
    const view = this.store.view();
    const data = this.store.data();
    if (!view || !data) return [];
    return feature.results.flatMap((r) => {
      if (r.type !== 'spellAttack') return [];
      const spell = { school: r.school } as Spell;
      const attribute = schoolAttribute(spell, data.spells.schools);
      const ctx = {
        mods: view.mods,
        proficiencyBonus: view.proficiencyBonus,
        fatigueMod: view.fatigueMod,
        encumbrance: view.encumbrance.tier,
        modifiers: view.modifiers,
      };
      const proficient = view.proficiencies.schools.includes(r.school);
      return [
        this.roller.hitFollowUp({
          title: `${feature.name} attack`,
          parts: spellHitParts(spell, attribute, ctx, proficient, {
            hitExtra: bonusParts(view.applied, 'attackBonus'),
          }),
          hit: true,
          damage: [
            { label: r.label, formula: { dice: parseDice(r.dice), parts: [] }, onHit: true },
          ],
        }),
      ];
    });
  }
}
