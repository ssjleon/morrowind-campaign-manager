/**
 * What casting a spell on yourself, reading a scroll, drinking a potion or using an item puts
 * on the character by itself (Feather, Burden): the effects are added in the same write as the
 * magicka, the potion or the charge. Pure: the dice and the ids come in through EffectTools.
 */
import { PlayEffect, Spell } from '../../../models';
import {
  CarryGain,
  carryOfPotion,
  carryOfSpell,
  carryText,
  MAX_EFFECTS,
  roundsText,
  TOO_MANY_EFFECTS,
  withCarry,
} from '../../../rules/carry';
import { CatalogEntry } from '../../../rules/catalog';
import { ActionResult } from './actions';
import { InventoryResult } from './armory-actions';

/** A new effect id, unique within the character. */
export function newEffectId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface EffectTools {
  /** Rolls dice such as "1d4 + 1". */
  roll: (dice: string) => number;
  newId: () => string;
}

/** An effect to add; dice are rolled when it is. */
export type EffectGain = CarryGain;

/** What these spells give their caster. */
export function gainsOfSpells(spells: readonly Spell[], source?: string, times = 1): EffectGain[] {
  return spells.flatMap((s) => carryOfSpell(s, source ?? s.name, times) ?? []);
}

/** What using this item's Used enchantment gives its wearer. */
export function gainsOfUse(entry: CatalogEntry): EffectGain[] {
  const e = entry.enchantment;
  if (e?.kind !== 'used') return [];
  const carry: EffectGain[] = e.carry
    ? [
        {
          kind: 'feather',
          amount: e.carry.amount,
          source: entry.name,
          duration: roundsText(e.carry.rounds),
          origin: 'cast',
        },
      ]
    : [];
  return [...carry, ...gainsOfSpells(e.spells, entry.name)];
}

/** What drinking this potion gives. */
export function gainsOfPotion(entry: CatalogEntry): EffectGain[] {
  return carryOfPotion(entry.potion?.effects ?? [], entry.name);
}

/** The effects list with the gains added, and what to say about it ('' when nothing changed). */
export function addGains(
  effects: readonly PlayEffect[],
  gains: readonly EffectGain[],
  tools: EffectTools,
): { effects: PlayEffect[]; text: string } | { problem: string } {
  let next = [...effects];
  const lines: string[] = [];
  for (const gain of gains) {
    const amount =
      typeof gain.amount === 'number' ? gain.amount : Math.max(1, tools.roll(gain.amount));
    const { duration } = gain;
    next = withCarry(next, { ...gain, amount, target: 'carry', id: tools.newId() });
    const rolled = typeof gain.amount === 'string' ? ` (${gain.amount})` : '';
    lines.push(
      `${carryText({ kind: gain.kind, amount })}${rolled}${duration ? `, ${duration}` : ''}`,
    );
  }
  if (next.length > MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  return { effects: next, text: lines.join('; ') };
}

/** A cast, with what the spell puts on its caster. */
export function withCastGains(
  result: ActionResult,
  gains: readonly EffectGain[],
  tools: EffectTools,
): ActionResult {
  if ('problem' in result || !gains.length) return result;
  const added = addGains(result.state.effects, gains, tools);
  if ('problem' in added) return added;
  return {
    state: { ...result.state, effects: added.effects },
    log: { ...result.log, text: `${result.log.text}; ${added.text}` },
  };
}

/** An inventory action (a potion, a scroll, an item's use), with what it puts on you. */
export function withItemGains(
  result: InventoryResult,
  effects: readonly PlayEffect[],
  gains: readonly EffectGain[],
  tools: EffectTools,
): InventoryResult {
  if ('problem' in result || !gains.length) return result;
  const added = addGains(effects, gains, tools);
  if ('problem' in added) return added;
  return {
    commit: {
      ...result.commit,
      effects: added.effects,
      log: { ...result.commit.log, text: `${result.commit.log.text}; ${added.text}` },
    },
  };
}
