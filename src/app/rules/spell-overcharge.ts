/**
 * Overcharging a spell (Classes, Wizard: Overcharge and Grand Working): "A damaging spell rolls
 * one extra damage die; any other spell either lasts twice as long or has +2 to its Spell Save
 * DC, your choice." Pure.
 */
import { Spell } from '../models';
import { usesSaveDC } from './spell-rolls';

export type SpellOvercharge = 'die' | 'duration' | 'dc';

/** What overcharging adds to a Spell Save DC. */
export const OVERCHARGE_DC = 2;

/** How the journal says it. */
export const OVERCHARGE_TEXT: Record<SpellOvercharge, string> = {
  die: '+1 damage die',
  duration: 'lasts twice as long',
  dc: `+${OVERCHARGE_DC} to the save DC`,
};

/** The choices' buttons. */
export const OVERCHARGE_LABEL: Record<SpellOvercharge, string> = {
  die: '+1 damage die',
  duration: 'Twice as long',
  dc: `+${OVERCHARGE_DC} save DC`,
};

/**
 * What overcharging this spell can do; with two, the player picks. A spell whose duration is only
 * in its description counts as lasting.
 */
export function spellOvercharges(
  spell: Pick<Spell, 'id' | 'damage' | 'durationTurns' | 'effectDuration' | 'save'>,
): SpellOvercharge[] {
  if (spell.damage.length) return ['die'];
  const lasts = !!spell.durationTurns || !!spell.effectDuration;
  return [
    ...(lasts || !usesSaveDC(spell) ? (['duration'] as const) : []),
    ...(usesSaveDC(spell) ? (['dc'] as const) : []),
  ];
}
