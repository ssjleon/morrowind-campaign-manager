/**
 * Summons, companions and creatures taken over (rules/controlled.ts), pure: the CreatureEffects in the character's `effects` list, how many
 * the character may keep, and their Health. What the stat block shows is campaigns/creatures.ts.
 *
 * Bestiary (p. 6), "Summoned creatures": "you have complete control of a summon ... It acts right
 * after you in the initiative order, and you can only have one active summon at a time." and "it
 * lasts as long as the spell says, or until it drops to 0 Health". The duration is text only.
 * A Beastmaster's companion (Classes, Green Pact Taming) is the player's until released or dead.
 */
import { CreatureEffect, CreatureKind, PlayEffect, Spell } from '../models';
import { controlEndedText } from './controlled';
import { AppliedModifier } from './features';
import { EnemyDefenses, damageEnemy, defensesAgainst, healEnemy, healthBar } from './enemy-health';
import { DamageType } from './defenses';

export const isCreature = (effect: PlayEffect): effect is CreatureEffect =>
  effect.target === 'creature';

export function creatureEffects(effects: readonly PlayEffect[]): CreatureEffect[] {
  return effects.filter(isCreature);
}

export function summonsOf(effects: readonly PlayEffect[]): CreatureEffect[] {
  return creatureEffects(effects).filter((c) => c.kind === 'summon');
}

export function companionsOf(effects: readonly PlayEffect[]): CreatureEffect[] {
  return creatureEffects(effects).filter((c) => c.kind === 'companion');
}

/** Every creature a spell or an item summons: its Bestiary name and colour (creatures.json). */
export const SUMMONABLE: Record<string, { name: string; color: string }> = {
  'ancestral-ghost': { name: 'Ancestral Ghost', color: 'undead' },
  'skeletal-minion': { name: 'Skeletal Minion', color: 'undead' },
  bonewalker: { name: 'Bonewalker', color: 'undead' },
  'least-bonewalker': { name: 'Least Bonewalker', color: 'undead' },
  'greater-bonewalker': { name: 'Greater Bonewalker', color: 'undead' },
  bonelord: { name: 'Bonelord', color: 'undead' },
  scamp: { name: 'Scamp', color: 'daedra' },
  clannfear: { name: 'Clannfear', color: 'daedra' },
  'flame-atronach': { name: 'Flame Atronach', color: 'daedra' },
  'frost-atronach': { name: 'Frost Atronach', color: 'daedra' },
  'storm-atronach': { name: 'Storm Atronach', color: 'daedra' },
  dremora: { name: 'Dremora', color: 'daedra' },
  hunger: { name: 'Hunger', color: 'daedra' },
  daedroth: { name: 'Daedroth', color: 'daedra' },
  'golden-saint': { name: 'Golden Saint', color: 'daedra' },
  'winged-twilight': { name: 'Winged Twilight', color: 'daedra' },
  'centurion-sphere': { name: 'Centurion Sphere', color: 'constructs' },
};

/** The creature a summon spell calls ("summon-scamp" -> "scamp"), or null. */
export function creatureOfSpell(spell: Pick<Spell, 'id' | 'group'>): string | null {
  if (spell.group !== 'Summoning') return null;
  const id = spell.id.replace(/^summon-/, '');
  return id in SUMMONABLE ? id : null;
}

/** What it is to the player, on the sheet and the DM's view of it. */
export const CREATURE_LABEL: Record<CreatureKind, string> = {
  summon: 'Summon',
  companion: 'Companion',
  controlled: 'Controlled',
};

/** "Scamp (Manami)": what everyone sees, on the stat block and in the initiative order. */
export function creatureName(creature: string, character: string): string {
  return `${creature} (${character})`;
}

/** One feature's numbers for the character's creatures, with the bonuses worked out. */
export interface CreatureBonus {
  /** The feature's name. */
  source: string;
  of: CreatureKind;
  undeadOnly: boolean;
  hit: number;
  damage: number;
  saves: number;
  health: number;
  /** Its attacks count as Silver-grade and it attacks twice when commanded (Apex Pack). */
  apex: boolean;
}

/** What the sheet knows about the owner that its creatures' numbers need. */
export interface CreatureOwner {
  name: string;
  level: number;
  proficiencyBonus: number;
  /** How many of each kind it may keep (companions: 0 without Green Pact Taming). */
  limits: Record<'summon' | 'companion', number>;
  /** Binder, Bound Commander: summons last this many times as long. */
  summonTimes: number;
  /** Empowered Summons: temporary Health a new summon starts with. */
  summonTemp: number;
  bonuses: CreatureBonus[];
}

/** Reads the `creature` modifiers of the features that apply. */
export function creatureOwner(
  name: string,
  level: number,
  proficiencyBonus: number,
  applied: readonly AppliedModifier[],
): CreatureOwner {
  const owner: CreatureOwner = {
    name,
    level,
    proficiencyBonus,
    limits: { summon: 1, companion: 0 },
    summonTimes: 1,
    summonTemp: 0,
    bonuses: [],
  };
  const value = (n: number | 'prof' | undefined) => (n === 'prof' ? proficiencyBonus : (n ?? 0));
  for (const { modifier: m, feature } of applied) {
    if (m.type === 'durationMultiplier' && m.spells.groups?.includes('Summoning')) {
      owner.summonTimes *= m.value;
    }
    if (m.type !== 'creature') continue;
    if (m.keep) owner.limits[m.of] = Math.max(owner.limits[m.of], m.keep);
    if (m.of === 'summon') owner.summonTemp += (m.tempPerLevel ?? 0) * level;
    const bonus: CreatureBonus = {
      source: feature.name,
      of: m.of,
      undeadOnly: !!m.undead,
      hit: value(m.hit),
      damage: value(m.damage),
      saves: value(m.saves),
      health: (m.healthPerLevel ?? 0) * level,
      apex: !!m.apex,
    };
    if (bonus.hit || bonus.damage || bonus.saves || bonus.health || bonus.apex) {
      owner.bonuses.push(bonus);
    }
  }
  return owner;
}

/** The bonuses this creature gets; one taken over gets none. */
export function bonusesFor(
  owner: CreatureOwner,
  creature: Pick<CreatureEffect, 'kind' | 'color'>,
): CreatureBonus[] {
  return owner.bonuses.filter(
    (b) => b.of === creature.kind && (!b.undeadOnly || creature.color === 'undead'),
  );
}

/**
 * Its maximum Health. A companion (Green Pact Taming): "(its level + your level) × 5, or its own
 * Health if that is higher"; a summon its own, plus Deathly Strength's; one taken over the
 * Bestiary's when it was.
 */
export function creatureMaxHealth(
  creature: Pick<CreatureEffect, 'kind' | 'color' | 'max'>,
  bestiary: { level: number; health: number },
  owner: CreatureOwner,
): number {
  if (creature.kind === 'controlled') return creature.max ?? bestiary.health;
  const own =
    creature.kind === 'companion'
      ? Math.max(bestiary.health, (bestiary.level + owner.level) * 5)
      : bestiary.health;
  return own + bonusesFor(owner, creature).reduce((n, b) => n + b.health, 0);
}

/** Its Health now; at least 1 while it is there (the maximum may have dropped with the level). */
export function creatureHealth(creature: Pick<CreatureEffect, 'lost'>, max: number): number {
  return Math.min(max, Math.max(1, max - creature.lost));
}

/** The bar everyone sees, a whole percent. */
export function creatureBar(creature: Pick<CreatureEffect, 'lost'>, max: number): number {
  return healthBar(creatureHealth(creature, max), max);
}

export interface CreatureHit {
  amount: number;
  type: DamageType | null;
  /** A normal weapon (false: silver-grade or better, bound, enchanted, or a spell). */
  normalWeapon: boolean;
}

export interface CreatureDamage {
  before: number;
  after: number;
  /** After the defenses. */
  taken: number;
  /** Taken by the temporary Health. */
  absorbed: number;
  temp: number;
  parts: string[];
}

/** Damage after its defenses (the same rules as enemies); temporary Health takes it first. */
export function damageCreature(
  creature: Pick<CreatureEffect, 'lost' | 'temp' | 'name'>,
  max: number,
  hit: CreatureHit,
  defenses: EnemyDefenses,
): CreatureDamage {
  const before = creatureHealth(creature, max);
  const { taken, parts } = damageEnemy(
    before,
    hit.amount,
    hit.type,
    defensesAgainst(defenses, creature.name, hit.normalWeapon),
  );
  const absorbed = Math.min(creature.temp, taken);
  return {
    before,
    after: Math.max(0, before - (taken - absorbed)),
    taken,
    absorbed,
    temp: creature.temp - absorbed,
    parts,
  };
}

export function healCreature(creature: Pick<CreatureEffect, 'lost'>, max: number, amount: number) {
  return healEnemy(creatureHealth(creature, max), max, amount);
}

/** The effects with this creature changed. */
export function withCreature(
  effects: readonly PlayEffect[],
  id: string,
  change: Partial<
    Pick<CreatureEffect, 'lost' | 'temp' | 'duration' | 'magickaSpent' | 'fatigueSpent'>
  >,
): PlayEffect[] {
  return effects.map((e) => (isCreature(e) && e.id === id ? { ...e, ...change } : e));
}

/**
 * How many of the active ones must go before `count` new ones fit. Several at once (Scourge,
 * Aryon's Helper) come as a group that takes every place, whatever the limit.
 */
export function mustReplace(active: number, count: number, limit: number): number {
  return count > 1 ? active : Math.max(0, active + count - Math.max(1, limit));
}

/** One creature that stays after a rest, and what it got back. */
function afterRest(
  e: CreatureEffect,
  rest: { long: true } | { healed: number },
): { effect: CreatureEffect; text: string | null } {
  const long = 'long' in rest;
  // A summon regains fatigue, but only a companion heals with its owner.
  const lost = e.kind === 'summon' ? e.lost : long ? 0 : Math.max(0, e.lost - rest.healed);
  const { magickaSpent = 0, fatigueSpent = 0, ...rested } = e;
  const keepsMagicka = !long && magickaSpent > 0;
  const back = [fatigueSpent ? 'fatigue' : '', long && magickaSpent ? 'magicka' : ''].filter(
    Boolean,
  );
  const parts = [
    lost === e.lost ? '' : `healed ${e.lost - lost}`,
    back.length ? `regained all its ${back.join(' and ')}` : '',
  ].filter(Boolean);
  return {
    effect: { ...rested, lost, ...(keepsMagicka && { magickaSpent }) },
    text: parts.length ? `${e.name} ${parts.join(' and ')}` : null,
  };
}

/**
 * What a rest does (Green Pact Taming: "It regains Health and fatigue on rests as you do"):
 * a long rest heals companions fully and ends the summons; after a short rest companions heal
 * what the player's hit dice healed. Both end control: it never lasts longer than 10 minutes.
 * Fatigue comes back with any rest, magicka with a long one (Basic Rules, Fatigue and Magicka).
 */
export function creaturesAfterRest(
  effects: readonly PlayEffect[],
  rest: { long: true } | { healed: number },
): { effects: PlayEffect[]; ended: string[]; healed: string[]; released: string[] } {
  const released: string[] = [];
  const ended: string[] = [];
  const healed: string[] = [];
  const next = effects.flatMap((e): PlayEffect[] => {
    if (!isCreature(e)) return [e];
    if (e.kind === 'controlled') {
      released.push(controlEndedText(e));
      return [];
    }
    if (e.kind === 'summon' && 'long' in rest) {
      ended.push(e.name);
      return [];
    }
    const { effect, text } = afterRest(e, rest);
    if (!text) return [e];
    healed.push(text);
    return [effect];
  });
  return { effects: next, ended, healed, released };
}
