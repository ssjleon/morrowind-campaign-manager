/**
 * Creatures the character takes over, pure: Beast Tongue (Basic Rules, Wood Elf), Command Creature
 * and Command Humanoid (Spellbook, Command), Command the Dead (Classes, Necromancer 11), and the
 * two items that command. Each is a CreatureEffect of kind 'controlled' with the plain Bestiary
 * numbers. Durations are text only.
 *
 * Summon places (Spellbook, Summoning: "you can only have 1 active summon at a time (includes
 * commanded creatures or humanoids)"): count them with `takesSummonPlace`, never with
 * `summonsOf`, which is for features about summoned creatures only (Master Conjurer...).
 */
import { ControlBy, ControlId, CreatureEffect, PlayEffect, Spell } from '../models';

/** What the lists need to know of a Bestiary entry (campaigns/bestiary.ts). */
export interface Controllable {
  kind: 'creature' | 'npc' | 'named';
  /** Creatures: the book's type, e.g. "beast (kwama)". */
  type: string;
  color: string;
  level: number;
}

const typeStarts = (e: Controllable, word: string) =>
  e.kind === 'creature' && e.type.toLowerCase().startsWith(word);

/** People, and creatures whose type starts with "humanoid"; the two gods never. */
const isHumanoid = (e: Controllable) =>
  e.kind === 'creature' ? typeStarts(e, 'humanoid') : e.color !== 'divine';

const isNotHumanoid = (e: Controllable) => e.kind === 'creature' && !typeStarts(e, 'humanoid');

/** Each way to take over: who it works on, and what the picker says about it. */
export const CONTROLS: Record<
  ControlId,
  { by: ControlBy; who: string; allows: (e: Controllable) => boolean }
> = {
  'beast-tongue': {
    by: 'beast-tongue',
    who: 'Creatures of the beast type.',
    allows: (e) => typeStarts(e, 'beast'),
  },
  'command-creature': {
    by: 'command',
    who: 'Every creature that isn’t a humanoid.',
    allows: isNotHumanoid,
  },
  'command-humanoid': { by: 'command', who: 'Humanoids and people.', allows: isHumanoid },
  // Amulet of Domination, Aryon's Dominator: "a creature of level N or lower".
  'command-any': {
    by: 'command',
    who: 'Creatures and people.',
    allows: (e) => isHumanoid(e) || isNotHumanoid(e),
  },
  'command-the-dead': {
    by: 'command-the-dead',
    who: 'Undead creatures.',
    allows: (e) => typeStarts(e, 'undead'),
  },
};

/** One use of a way to take over, before a creature is picked. */
export interface ControlRequest {
  control: ControlId;
  /** What takes over, as the sheet names it: "Command Creature", "Amulet of Domination". */
  source: string;
  /** The Willpower save's DC; null for Beast Tongue (no save). */
  dc: number | null;
  /** e.g. "6 rounds". Never counted. */
  duration: string | null;
  /** The two items only: the highest level they work on. */
  maxLevel: number | null;
}

export function canControl(
  entry: Controllable,
  request: Pick<ControlRequest, 'control' | 'maxLevel'>,
): boolean {
  return (
    CONTROLS[request.control].allows(entry) &&
    (request.maxLevel === null || entry.level <= request.maxLevel)
  );
}

/** Command Creature and Command Humanoid; null for every other spell. */
export function controlOfSpell(spell: Pick<Spell, 'id'>): ControlId | null {
  return spell.id === 'command-creature' || spell.id === 'command-humanoid' ? spell.id : null;
}

type Kinds = Pick<CreatureEffect, 'kind' | 'by' | 'color'>;

/** Summons, and what a Command spell, scroll or item took over. */
export function takesSummonPlace(effect: Kinds): boolean {
  return effect.kind === 'summon' || (effect.kind === 'controlled' && effect.by === 'command');
}

/** The creatures in the summon places now. */
export function inSummonPlaces(effects: readonly PlayEffect[]): CreatureEffect[] {
  return effects.filter((e): e is CreatureEffect => e.target === 'creature' && takesSummonPlace(e));
}

/**
 * Bone Armor ("While you control an undead summon"): an undead summon, or undead taken over with a
 * Command spell or item or with Command the Dead.
 */
export function controlsUndead(effects: readonly PlayEffect[]): boolean {
  return effects.some(
    (e) =>
      e.target === 'creature' &&
      e.color === 'undead' &&
      (takesSummonPlace(e) || e.by === 'command-the-dead'),
  );
}

/**
 * "Control of Wolf ended (23 / 40 Health, 6 / 11 fatigue)": the DM adds the enemy back with that.
 * Magicka and fatigue only when some was spent and the maximum is known.
 */
export function controlEndedText(
  creature: Pick<
    CreatureEffect,
    'name' | 'lost' | 'max' | 'maxMagicka' | 'maxFatigue' | 'magickaSpent' | 'fatigueSpent'
  >,
): string {
  const { name, lost, max } = creature;
  const left = (most: number | undefined, spent: number | undefined, label: string) =>
    most && spent ? [`${Math.max(0, most - spent)} / ${most} ${label}`] : [];
  const parts = [
    ...(max ? [`${Math.max(1, max - lost)} / ${max} Health`] : []),
    ...left(creature.maxMagicka, creature.magickaSpent, 'magicka'),
    ...left(creature.maxFatigue, creature.fatigueSpent, 'fatigue'),
  ];
  return `Control of ${name} ended${parts.length ? ` (${parts.join(', ')})` : ''}`;
}
