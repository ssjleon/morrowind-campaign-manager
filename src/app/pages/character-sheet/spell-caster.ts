import { inject, Injectable } from '@angular/core';
import { spellDuration } from '../../rules/carry';
import { aSave, formatParts, sumParts } from '../../rules/roll-parts';
import { OVERCHARGE_DC, OVERCHARGE_LABEL, SpellOvercharge } from '../../rules/spell-overcharge';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { ControlActions } from './control-actions';
import { InventoryActions } from './inventory-actions';
import { ActionResult, castFree, castSpell } from './logic/actions';
import { controlsOfSpells } from './logic/control-results';
import { SpellView } from './logic/derive';
import { gainsOfSpells, withCastGains } from './logic/spell-effects';
import { refusal, RollOutcome, SheetRoller } from './roller';
import { SheetStore } from './sheet-store';

/**
 * Casts a known spell, for its magicka or for free (Spell Mastery, Curing Touch, Saint's Path,
 * Grand Working): one path for the Spells tab and the feature rows. Every check and question comes
 * first; then the magicka or the use, what the spell puts on its caster (Feather, bound equipment)
 * and the journal line are one write; the result offers the hit, damage or healing roll.
 * Provided by the page. Null when the player cancels a question: nothing is spent.
 */
@Injectable()
export class SpellCaster {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly inventory = inject(InventoryActions);
  private readonly confirm = inject(ConfirmService);
  private readonly control = inject(ControlActions);

  /** For its magicka; `overcharged` pays half again (Wizard). */
  cast(spellId: string, overcharged = false): Promise<RollOutcome | null> {
    return this.run(spellId, overcharged, (state, spell, overcharge) =>
      overcharged && !overcharge
        ? { problem: `${spell.spell.name} can't be overcharged` }
        : castSpell(state, this.store.view()!, spell, overcharge),
    );
  }

  /** With a feature's free cast (its powerUses key). */
  castFree(spellId: string, key: string): Promise<RollOutcome | null> {
    const free = this.find(spellId)?.freeCasts.find((f) => f.key === key);
    return this.run(spellId, !!free?.overcharged, (state, spell, overcharge) =>
      castFree(state, spell, key, overcharge),
    );
  }

  /** The latest numbers, not the ones a button was drawn with. */
  private find(spellId: string): SpellView | undefined {
    return this.store.view()?.spells.find((s) => s.spell.id === spellId);
  }

  private async run(
    spellId: string,
    overcharged: boolean,
    pay: (
      state: NonNullable<ReturnType<SheetStore['state']>>,
      spell: SpellView,
      overcharge: SpellOvercharge | null,
    ) => ActionResult,
  ): Promise<RollOutcome | null> {
    const before = this.find(spellId);
    const start = this.store.state();
    if (!start || !this.store.view()) return refusal('Cast', 'The sheet is still loading');
    if (!before) return refusal('Cast', "You don't know that spell");
    const title = `Cast ${before.spell.name}`;
    const kinds = overcharged ? before.overchargeKinds : [];

    // Refused: said before any question.
    const tried = pay(start, before, kinds[0] ?? null);
    if ('problem' in tried) return refusal(title, tried.problem);

    let overcharge: SpellOvercharge | null = kinds[0] ?? null;
    if (kinds.length > 1) {
      overcharge = (await this.confirm.choose({
        title: `Overcharge ${before.spell.name}`,
        message: 'What does the overcharge do?',
        choices: kinds.map((id) => ({ id, label: OVERCHARGE_LABEL[id] })),
      })) as SpellOvercharge | null;
      if (!overcharge) return null;
    }
    // Overcharge and Binder change how long it lasts.
    const times = before.durationTimes * (overcharge === 'duration' ? 2 : 1);
    const gains = await this.inventory.askGains(gainsOfSpells([before.spell], undefined, times));
    if (!gains) return null;
    const check = await this.inventory.checkGains(gains);
    if (check === 'cancelled') return null;
    if (check) return refusal(title, check);

    const state = this.store.state();
    const spell = this.find(spellId);
    if (!state || !spell) return refusal(title, 'The sheet is still loading');
    const result = withCastGains(pay(state, spell, overcharge), gains, this.roller.effectTools);
    const problem = this.store.apply(result);
    if (problem || !('log' in result)) return refusal(title, problem ?? '');
    return this.outcome(title, spell, overcharge, times, result.log.text);
  }

  /** What was cast, its save DC, and the rolls it offers. */
  private outcome(
    title: string,
    spell: SpellView,
    overcharge: SpellOvercharge | null,
    times: number,
    detail: string,
  ): RollOutcome {
    const name = spell.spell.name;
    const followUps = this.roller.spellFollowUps(
      name,
      spell.hitParts,
      spell.damage,
      spell.critMin,
      overcharge === 'die',
      spell.sneakAttack
        ? [{ label: spell.sneakAttack.label, formula: spell.sneakAttack.formula, onHit: true }]
        : [],
      spell.autoHit,
    );
    if (spell.healing) followUps.push(this.roller.healingFollowUp(name, spell.healing));
    const dcParts = spell.saveDCParts && [
      ...spell.saveDCParts,
      ...(overcharge === 'dc' ? [{ label: 'Overcharge', value: OVERCHARGE_DC }] : []),
    ];
    const dc = dcParts && `${sumParts(dcParts)} (${formatParts(dcParts)})`;
    const lasts = spellDuration(spell.spell, times);
    const saveDC = dcParts ? sumParts(dcParts) : null;
    const questions = this.control.askSaves(controlsOfSpells([spell.spell], saveDC, { times }));
    const notes = [
      dc && spell.spell.save ? `Targets make ${aSave(spell.spell.save)} against DC ${dc}.` : null,
      dc && !spell.spell.save ? `The lock level is ${dc}.` : null,
      overcharge === 'duration'
        ? `Overcharge: lasts twice as long${lasts ? ` (${lasts})` : ''}.`
        : null,
      ...spell.notes,
    ].filter(Boolean);
    return {
      title,
      total: null,
      detail,
      critical: false,
      autoMiss: false,
      note: notes.length ? notes.join(' ') : null,
      followUps,
      questions,
    };
  }
}
