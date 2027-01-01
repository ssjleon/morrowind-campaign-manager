/**
 * The DM's rolls for an enemy (campaigns part 5), pure: what a stat block button rolls, with
 * the book's numbers (rules/stat-block-rolls.ts), and how the result reads. The DM screen's
 * EnemyRoller asks the roll mode, rolls with these, and keeps the result in the encounter's
 * DM-only recent rolls. Nothing here touches a player's character: the DM tells them.
 */
import { AttributeId, ConditionId, ConditionRule, DmRoll, RollPart } from '../models';
import { actProblem, saveAutoFail } from '../rules/conditions';
import { D20Roll } from '../rules/d20';
import { DamageRoll, parseDice, rollDamage } from '../rules/dice-expression';
import { CreaturePools, withCollapsed } from '../rules/creature-pools';
import { RandomSource } from '../rules/dice';
import { conditionAttackModes, conditionCheckModes, ModeSource } from '../rules/roll-mode';
import {
  enemyCheckParts,
  enemyHitParts,
  enemySaveParts,
  enemySkillParts,
  modeTraits,
  ParsedDamage,
  ParsedHit,
  ParsedSave,
} from '../rules/stat-block-rolls';
import { EnemyBlock } from './stat-block';

/** A roll asked for from a stat block (the DM screen's EnemyRoller carries it out). */
export type StatRoll =
  | { kind: 'hit'; title: string; hit: ParsedHit; damage: ParsedDamage[]; save: ParsedSave | null }
  | { kind: 'damage'; title: string; damage: ParsedDamage[]; save: ParsedSave | null }
  | { kind: 'dice'; title: string; dice: string; label: string }
  | { kind: 'check' | 'save'; attribute: AttributeId; label: string; score: number }
  | { kind: 'skill'; skill: { name: string; bonus: number } };

/** The enemy as a roll needs it. */
export interface RollingEnemy {
  /** The DM's name for it: "Kagouti 2". */
  name: string;
  block: EnemyBlock;
  conditions: readonly ConditionId[];
  /** Its fatigue: the band goes on every d20 roll; at 0 it can't act. */
  pools: Pick<CreaturePools, 'modifier' | 'collapsed'>;
}

/** A d20 roll to make: its parts and what may give it advantage or disadvantage. */
export interface D20Plan {
  title: string;
  parts: RollPart[];
  hit: boolean;
  sources: ModeSource[];
  /** Notes shown with the result ("Save DC 14 Agility, half on a success"). */
  notes: string[];
}

const ATTRIBUTE_NAME: Record<string, string> = {
  strength: 'Strength',
  intelligence: 'Intelligence',
  willpower: 'Willpower',
  agility: 'Agility',
  speed: 'Speed',
  endurance: 'Endurance',
  personality: 'Personality',
  luck: 'Luck',
};

export function saveText(save: ParsedSave): string {
  return `Save DC ${save.dc} ${ATTRIBUTE_NAME[save.attribute]}${save.half ? ', half on a success' : ''}`;
}

/** The traits' "advantage on ..." sentences, as hints the DM clicks when they apply. */
function traitHints(block: EnemyBlock): ModeSource[] {
  // A chosen race's are known exactly (block.race.saveHints), and only for saves.
  return modeTraits(block.race ? block.traits : [...block.traits, ...block.racialTraits]);
}

/**
 * What a d20 button rolls, or why it can't (`refused`: the enemy can't act; `autoFail`: a
 * Strength or Agility save while Unconscious, Paralyzed or Stunned). Null: not a d20 roll.
 */
export function d20Plan(
  request: StatRoll,
  enemy: RollingEnemy,
  rules: readonly ConditionRule[],
): D20Plan | { refused: string } | { autoFail: string; title: string } | null {
  const { block, pools } = enemy;
  const conditions = withCollapsed(enemy.conditions, pools.collapsed);
  // As for characters: nothing to add while Steady, and Collapsed saves roll without it.
  const withFatigue = (parts: RollPart[]): RollPart[] =>
    pools.modifier ? [...parts, { label: 'Fatigue', value: pools.modifier }] : parts;
  const hints = traitHints(block);
  const title = (what: string) => `${enemy.name}: ${what}`;
  if (request.kind === 'hit' || request.kind === 'check' || request.kind === 'skill') {
    const problem = actProblem(conditions, rules);
    if (problem) return { refused: problem.replace("you can't act", "it can't act") };
  }
  switch (request.kind) {
    case 'hit':
      return {
        title: title(`${request.title} (${request.hit.label.toLowerCase()})`),
        parts: withFatigue(enemyHitParts(request.hit)),
        hit: true,
        sources: [...conditionAttackModes(conditions), ...hints],
        notes: request.save ? [saveText(request.save)] : [],
      };
    case 'check':
      return {
        title: title(`${request.label} check`),
        parts: withFatigue(enemyCheckParts(request.attribute, request.score)),
        hit: false,
        sources: [...conditionCheckModes(conditions), ...hints],
        notes: [],
      };
    case 'skill':
      return {
        title: title(`${request.skill.name} check`),
        parts: withFatigue(enemySkillParts(request.skill)),
        hit: false,
        sources: [...conditionCheckModes(conditions), ...hints],
        notes: [],
      };
    case 'save': {
      const fail = saveAutoFail(conditions, request.attribute, rules);
      if (fail) return { autoFail: fail, title: title(`${request.label} save`) };
      return {
        title: title(`${request.label} save`),
        parts: withFatigue(enemySaveParts(request.attribute, request.score, block.saves)),
        hit: false,
        sources: [...hints, ...(block.race?.saveHints ?? [])],
        notes: block.race?.saveNotes[request.attribute] ?? [],
      };
    }
    default:
      return null;
  }
}

/** "Critical hit: 24 to hit", "Natural 1: a miss", "17 to hit", "Check: 12". */
export function d20Headline(roll: D20Roll, hit: boolean): string {
  if (!hit) return `${roll.total}`;
  if (roll.critical) return `Critical hit: ${roll.total} to hit`;
  if (roll.autoMiss) return `Natural 1: a miss (${roll.total})`;
  return `${roll.total} to hit`;
}

export interface DamageResult {
  headline: string;
  detail: string;
  rolls: DamageRoll[];
}

/** Rolls every damage of an action (dice doubled on a critical, modifiers once). */
export function rollEnemyDamage(
  damage: readonly ParsedDamage[],
  random: RandomSource,
  critical = false,
): DamageResult {
  const rolls = damage.map((d) =>
    rollDamage({ dice: parseDice(d.dice), parts: [] }, random, critical),
  );
  const total = rolls.reduce((sum, r) => sum + r.total, 0);
  const typed = damage.map((d, i) => `${rolls[i].total}${d.type ? ` ${d.type}` : ''}`);
  return {
    headline:
      damage.length === 1
        ? `${total}${damage[0].type ? ` ${damage[0].type}` : ''} damage`
        : `${total} damage (${typed.join(' + ')})`,
    detail: rolls
      .map((r, i) => `${r.detail}${damage[i].type ? ` ${damage[i].type}` : ''}`)
      .join('; '),
    rolls,
  };
}

/** Rolls a plain dice expression ("2d6" Health, "1d4-1 rounds"). */
export function rollEnemyDice(dice: string, random: RandomSource): DamageRoll {
  return rollDamage({ dice: parseDice(dice), parts: [], minimum: 0 }, random);
}

const TITLE_MAX = 80;
const TEXT_MAX = 300;

/** One line for the DM's recent rolls (the rules' sizes). */
export function dmRoll(title: string, text: string, at: number): DmRoll {
  const cut = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
  return { title: cut(title, TITLE_MAX), text: cut(text, TEXT_MAX), at };
}
