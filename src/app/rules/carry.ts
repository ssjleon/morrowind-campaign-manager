/**
 * Feather and Burden (Spellbook, Alteration; Armory, potions): Feather lets you carry that much
 * more, Burden makes your load count as that much heavier. Both change the encumbrance tier and
 * everything that follows from it (rules/encumbrance.ts adds them up). Pure.
 *
 * Effects from different sources add up. Casting the same spell or using the same item again
 * only starts it again. Potions don't stack (Armory, "No stacking"): the stronger one applies,
 * and drinking a second starts its duration again.
 */
import { CarryEffect, CarryKind, PlayEffect, PotionEffect, Spell } from '../models';

/** firestore.rules caps the list (Fortify, Feather, Burden and bound spells together). */
export const MAX_EFFECTS = 50;
export const TOO_MANY_EFFECTS = `At most ${MAX_EFFECTS} effects: remove one first`;

export const CARRY_LABEL: Record<CarryKind, string> = { feather: 'Feather', burden: 'Burden' };

/** A Feather or Burden effect a spell, potion or item gives; dice are still to be rolled. */
export interface CarryGain {
  kind: CarryKind;
  amount: number | string;
  source: string;
  duration: string | null;
  origin: 'cast' | 'potion';
}

export function isCarry(effect: PlayEffect): effect is CarryEffect {
  return effect.target === 'carry';
}

export function carryEffects(effects: readonly PlayEffect[], kind?: CarryKind): CarryEffect[] {
  return effects.filter(isCarry).filter((e) => !kind || e.kind === kind);
}

/** "10 rounds", "1 round", "1d4 rounds"; null when there is no duration. */
export function roundsText(rounds: number | string | null): string | null {
  if (rounds === null) return null;
  return `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
}

/** How long a spell lasts, `times` as long (Overcharge, Binder). */
export function spellDuration(spell: Spell, times = 1): string | null {
  const d = spell.effectDuration;
  if (d && 'dice' in d) return `${roundsText(d.dice)}${times > 1 ? ` × ${times}` : ''}`;
  const rounds = d ? d.rounds : spell.durationTurns;
  return roundsText(rounds === null ? null : rounds * times);
}

/** What casting this spell on yourself does to your carry weight, or null. */
export function carryOfSpell(spell: Spell, source: string, times = 1): CarryGain | null {
  if (spell.group !== 'Feather' || spell.target === 'other' || !spell.magnitude) return null;
  const amount = 'amount' in spell.magnitude ? spell.magnitude.amount : spell.magnitude.dice;
  return { kind: 'feather', amount, source, duration: spellDuration(spell, times), origin: 'cast' };
}

/** "20", "20 lb" or dice ("1d4 + 2"); null when it can't be read (it stays text). */
export function readStrength(strength: string | null): number | string | null {
  const text = strength?.trim() ?? '';
  const flat = /^(\d+)(?: ?(?:lb|points?))?$/i.exec(text);
  if (flat) return Number(flat[1]) || null;
  return /^\d*d\d+(?: ?[+-] ?\d+)?$/i.test(text) ? text : null;
}

/** The Feather and Burden among a drunk potion's (or an eaten ingredient's) effects. */
export function carryOfPotion(effects: readonly PotionEffect[], source: string): CarryGain[] {
  return effects.flatMap((e): CarryGain[] => {
    const kind = e.effect === 'Feather' ? 'feather' : e.effect === 'Burden' ? 'burden' : null;
    const amount = kind && readStrength(e.strength);
    if (!kind || amount === null) return [];
    return [{ kind, amount, source, duration: roundsText(e.durationRounds), origin: 'potion' }];
  });
}

/** Adds an automatic effect; see the file comment for what replaces what. */
export function withCarry(effects: readonly PlayEffect[], added: CarryEffect): PlayEffect[] {
  const same = (e: PlayEffect): e is CarryEffect =>
    isCarry(e) &&
    e.kind === added.kind &&
    e.origin === added.origin &&
    (added.origin === 'potion' || e.source === added.source);
  const before = effects.find(same);
  if (!before) return [...effects, added];
  const next =
    added.origin === 'potion' && before.amount > added.amount
      ? before
      : { ...added, id: before.id };
  return effects.map((e) => (e === before ? next : e));
}

/** "Feather +20 lb", "Burden 15 lb". */
export function carryText(effect: Pick<CarryEffect, 'kind' | 'amount'>): string {
  return effect.kind === 'feather' ? `Feather +${effect.amount} lb` : `Burden ${effect.amount} lb`;
}
