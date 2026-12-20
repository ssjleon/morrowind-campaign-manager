/**
 * A Bestiary enemy's Health on the DM screen, pure. The Bestiary (p. 6): "Immunities,
 * resistances and weaknesses: work as in the Basic Rules: immune takes no damage, resistant
 * takes half, weak takes double." and "Critical Weakness: takes triple damage from the listed
 * source". So the stat block's lines become `Defense`s and go through the same
 * `damageTaken` / `netDefense` as characters' damage (rules/defenses.ts).
 *
 * "Normal weapons: any weapon that is not Silver-grade in the Armory. Silver, Dwarven,
 * Orcish, Glass, Ebony, Daedric and Stalhrim weapons, Bound weapons, enchanted weapons of
 * any material (except Fury) and spells all bypass this immunity. For bows and crossbows,
 * either the bow or the ammunition being enchanted is enough." (Bestiary, p. 6)
 */
import { ConditionId, EnemyState } from '../models';
import { DAMAGE_TYPES, DamageType, damageTaken, Defense, DefenseKind } from './defenses';

/** One damage defense from a stat block line. */
export interface StatDefense {
  defense: DefenseKind;
  to: DamageType;
  /** "physical damage from normal weapons": silver-grade weapons and spells bypass it. */
  normalWeaponsOnly: boolean;
}

export interface EnemyDefenses {
  damage: StatDefense[];
  /** Conditions it is immune to (paralysis, charm, fear). */
  conditionImmunities: ConditionId[];
  /** Lines that need the DM: Dagoth Ur's "plus one element (see Heart-Bound)". */
  notes: string[];
}

/** Words the stat blocks use for conditions they are immune to. */
const CONDITION_WORDS: Record<string, ConditionId> = {
  paralysis: 'paralyzed',
  charm: 'charmed',
  fear: 'frightened',
};

/** What isn't a damage type or a condition: disease (cured, never rolled). */
const IGNORED = new Set(['disease']);

/** The words of one line ("frost, poison, disease; paralysis, charm and fear"). */
function parts(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/[;,]|\band\b/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Reads the Immunities, Resistances and Weaknesses lines. Throws on a word it doesn't know,
 * so a data change can't silently drop a defense (enemy-health.spec.ts reads every one).
 */
export function enemyDefenses(block: {
  immunities: string | null;
  resistances: string | null;
  weaknesses: string | null;
}): EnemyDefenses {
  const result: EnemyDefenses = { damage: [], conditionImmunities: [], notes: [] };
  const lines: [DefenseKind, string | null][] = [
    ['immunity', block.immunities],
    ['resistance', block.resistances],
    ['weakness', block.weaknesses],
  ];
  for (const [defense, text] of lines) {
    for (const part of parts(text)) {
      if (IGNORED.has(part)) continue;
      if (part.startsWith('plus one element')) {
        result.notes.push(`${cap(defense)} to one more element (see Heart-Bound): the DM decides`);
        continue;
      }
      const condition = CONDITION_WORDS[part];
      if (condition && defense === 'immunity') {
        result.conditionImmunities.push(condition);
        continue;
      }
      const normal = /^physical damage from normal weapons$/.exec(part);
      const type = normal ? 'physical' : part;
      if (!(DAMAGE_TYPES as readonly string[]).includes(type)) {
        throw new Error(`Unknown ${defense} in the Bestiary: "${part}"`);
      }
      result.damage.push({ defense, to: type as DamageType, normalWeaponsOnly: !!normal });
    }
  }
  return result;
}

function cap(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * The defenses that apply to one hit, as `netDefense` takes them. `normalWeapon` false: a
 * silver-grade (or better), bound or enchanted weapon, or a spell, which bypasses the
 * "from normal weapons" ones.
 */
export function defensesAgainst(
  defenses: EnemyDefenses,
  name: string,
  normalWeapon: boolean,
): Defense[] {
  return defenses.damage
    .filter((d) => normalWeapon || !d.normalWeaponsOnly)
    .map((d) => ({
      defense: d.defense,
      to: d.to,
      source: d.normalWeaponsOnly ? `${name} (Bestiary, normal weapons)` : `${name} (Bestiary)`,
    }));
}

/** Whether the normal-weapon question matters for this damage type. */
export function asksNormalWeapon(defenses: EnemyDefenses, type: DamageType | null): boolean {
  return defenses.damage.some((d) => d.normalWeaponsOnly && d.to === type);
}

export const ENEMY_STATES: readonly EnemyState[] = ['alive', 'unconscious', 'dead'];

/** The most Health an enemy may have (also checked by the rules). */
export const ENEMY_MAX_HEALTH = 10000;

export interface EnemyDamage {
  before: number;
  after: number;
  /** After the defenses (before the 0 clamp). */
  taken: number;
  /** Why it changed: "Fire ×½ (resistant): resistance: Dwarven Spectre (Bestiary)". */
  parts: string[];
}

/** Damage after the enemy's defenses; Health never goes below 0. */
export function damageEnemy(
  health: number,
  amount: number,
  type: DamageType | null,
  defenses: readonly Defense[],
): EnemyDamage {
  const taken = damageTaken(amount, type, defenses);
  return {
    before: health,
    after: Math.max(0, health - taken.amount),
    taken: taken.amount,
    parts: taken.parts,
  };
}

/** Healing; Health never goes above the maximum. */
export function healEnemy(
  health: number,
  max: number,
  amount: number,
): { before: number; after: number; healed: number } {
  const after = Math.min(max, health + amount);
  return { before: health, after, healed: after - health };
}

/**
 * The share of Health players see as a bar, a whole percentage: 0 only at 0 Health, so an
 * enemy with 1 Health left still shows a sliver (rounded up; the rules check the same sum).
 */
export function healthBar(health: number, max: number): number {
  if (health <= 0 || max <= 0) return 0;
  return Math.min(100, Math.ceil((health * 100) / max));
}

/** A rough wording of the bar, for screen readers and the DM's status lines. Never a number. */
export function healthWords(bar: number, state: EnemyState): string {
  if (state === 'dead') return 'Dead';
  if (state === 'unconscious') return 'Unconscious';
  if (bar >= 100) return 'Unhurt';
  if (bar >= 75) return 'Lightly hurt';
  if (bar >= 50) return 'Hurt';
  if (bar >= 25) return 'Badly hurt';
  return 'Near death';
}

/** Why the enemy can't have this condition, or null. */
export function conditionProblem(
  id: ConditionId,
  defenses: EnemyDefenses,
  name: string,
  conditionName: string,
): string | null {
  if (id === 'collapsed') return "Collapsed comes from fatigue 0: enemies' fatigue isn't tracked.";
  if (!defenses.conditionImmunities.includes(id)) return null;
  const word = Object.entries(CONDITION_WORDS).find(([, c]) => c === id)![0];
  return `${name} is immune to ${word} (Bestiary): it can't be ${conditionName.toLowerCase()}.`;
}
