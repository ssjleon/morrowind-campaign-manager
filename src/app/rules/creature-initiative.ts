/**
 * A Bestiary creature's or NPC's initiative (Basic Rules, Combat): d20 + Agility mod, the
 * same roll as a character's. A trait that gives "advantage on initiative rolls" (Feral
 * Instinct) rolls two d20 and keeps the higher.
 */
import { NamedText } from '../models';
import { attributeModifier } from './attribute-modifier';
import { initiativeParts } from './checks';
import { D20Roll, rollD20 } from './d20';
import { RandomSource } from './dice';

/** Whether any of the traits gives advantage on initiative rolls. */
export function hasInitiativeAdvantage(traits: readonly NamedText[] | undefined): boolean {
  return (traits ?? []).some((t) => /advantage on initiative/i.test(t.text));
}

export interface CreatureInitiativeInput {
  /** The Agility mod (creatureInitiativeMod). */
  initiativeMod: number;
  advantage: boolean;
}

/** The Agility mod a creature adds to initiative. */
export function creatureInitiativeMod(agility: number): number {
  return attributeModifier(agility);
}

/** Rolls the creature's initiative: total, and the detail "d20 (14) + Agi 2 = 16". */
export function rollCreatureInitiative(
  creature: CreatureInitiativeInput,
  random: RandomSource,
): D20Roll {
  return rollD20(initiativeParts(creature.initiativeMod), random, {
    mode: creature.advantage ? 'advantage' : 'normal',
  });
}
