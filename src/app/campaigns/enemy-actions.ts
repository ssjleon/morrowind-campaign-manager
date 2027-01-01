/**
 * What the DM's Health and condition actions on an enemy write (campaigns part 5), pure.
 * Each builder takes the enemy as it is NOW (the documents read inside the Firestore
 * transaction, InitiativeBackend.changeEnemy) and returns the full Health block for the
 * DM-only details and the public mirror for the entry, so two quick clicks or two DM tabs
 * add up instead of overwriting each other. The rules check the mirror (firestore.rules).
 */
import {
  AddedCondition,
  ConditionId,
  ConditionRule,
  EnemyDetails,
  EnemyHealth,
  EnemyInitiativeEntry,
  EnemyPublic,
  EnemyState,
} from '../models';
import {
  damageEnemy,
  defensesAgainst,
  EnemyDefenses,
  healEnemy,
  healthBar,
  healthWords,
} from '../rules/enemy-health';
import { actProblem } from '../rules/conditions';
import {
  changePool,
  CreaturePools,
  PoolBlock,
  PoolChange,
  poolsOf,
  SpentPools,
  withCollapsed,
} from '../rules/creature-pools';
import { DamageType } from '../rules/defenses';

/** Most conditions on one enemy (also checked by the rules). */
export const ENEMY_CONDITIONS_MAX = 12;
/** Labels' length (source, duration). */
export const CONDITION_LABEL_MAX = 60;

/**
 * The enemy's Health, filled in for documents from before part 5 (missing = the Bestiary's
 * Health, alive, no conditions). Null when neither is known.
 */
export function enemyHealthOf(
  details: Pick<EnemyDetails, 'health' | 'maxHealth' | 'state' | 'conditions'>,
  bestiaryHealth: number | null,
): EnemyHealth | null {
  if (typeof details.maxHealth === 'number' && typeof details.health === 'number') {
    return {
      health: details.health,
      maxHealth: details.maxHealth,
      state: details.state ?? (details.health > 0 ? 'alive' : 'dead'),
      conditions: details.conditions ?? [],
    };
  }
  if (bestiaryHealth === null) return null;
  return { health: bestiaryHealth, maxHealth: bestiaryHealth, state: 'alive', conditions: [] };
}

/** A new enemy's Health: the Bestiary's, full. */
export function freshHealth(health: number): EnemyHealth {
  return { health, maxHealth: health, state: 'alive', conditions: [] };
}

/**
 * What the public entry shows of it: the bar and the state always; the conditions and the
 * colour only while revealed (a hidden enemy gives nothing away).
 */
export function publicOf(h: EnemyHealth, revealed: boolean, color: string | null): EnemyPublic {
  return {
    bar: healthBar(h.health, h.maxHealth),
    state: h.state,
    conditions: revealed ? h.conditions : [],
    color: revealed ? color : null,
  };
}

/** The enemy now, as the transaction reads it. */
export interface EnemyNow {
  details: EnemyDetails;
  entry: EnemyInitiativeEntry;
}

/** What to write: both documents' fields, or delete both (Remove at 0 Health). */
export type EnemyUpdate =
  | {
      kind: 'update';
      details: EnemyHealth & SpentPools;
      entry: EnemyPublic & { name?: string | null; collapsed?: boolean };
      /** For the status line: "Kagouti 2: 30 → 24 (Fire ×½ ...)". */
      summary: string;
    }
  | { kind: 'remove'; summary: string };

/** Why nothing is written. `changed`: Health moved since the DM's screen showed it. */
export type EnemyRefusal = { kind: 'problem'; problem: string; changed?: boolean };

/** At 0 Health the DM keeps the enemy as dead or unconscious, or removes it. */
export type ZeroChoice = 'remove' | 'dead' | 'unconscious';

/** What every builder needs besides the enemy. */
export interface EnemyContext {
  /** The Bestiary's Health (for older documents), or null when the source is gone. */
  bestiaryHealth: number | null;
  /** The Bestiary colour key, shown to players only while revealed. */
  color: string | null;
}

function healthOf(now: EnemyNow, ctx: EnemyContext): EnemyHealth | EnemyRefusal {
  return (
    enemyHealthOf(now.details, ctx.bestiaryHealth) ?? {
      kind: 'problem',
      problem: `${now.details.name}'s Bestiary entry is gone, so its Health isn't known.`,
    }
  );
}

function update(
  now: EnemyNow,
  ctx: EnemyContext,
  h: EnemyHealth,
  summary: string,
  revealed = now.entry.name !== null,
): EnemyUpdate {
  return { kind: 'update', details: h, entry: publicOf(h, revealed, ctx.color), summary };
}

export interface DamageInput {
  amount: number;
  type: DamageType | null;
  /** A normal weapon (false: silver-grade or better, bound, enchanted, or a spell). */
  normalWeapon: boolean;
  defenses: EnemyDefenses;
  /** The DM's answer when the damage takes it to 0 Health (asked before the write). */
  zero: ZeroChoice | null;
}

/** "Fire ×½ (resistant): resistance: Dwarven Spectre (Bestiary)". */
export function damagePreview(
  now: EnemyNow,
  ctx: EnemyContext,
  input: Omit<DamageInput, 'zero'>,
): { before: number; after: number; taken: number; parts: string[] } | EnemyRefusal {
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  const defenses = defensesAgainst(input.defenses, now.details.name, input.normalWeapon);
  return damageEnemy(h.health, input.amount, input.type, defenses);
}

/**
 * Damage after its defenses. Reaching 0 needs the DM's `zero` answer: without one (it was
 * asked against an older Health) nothing is written and `changed` says why.
 */
export function damageUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  input: DamageInput,
): EnemyUpdate | EnemyRefusal {
  const name = now.details.name;
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 10000) {
    return { kind: 'problem', problem: 'Enter damage from 1 to 10000.' };
  }
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  if (h.health === 0) return { kind: 'problem', problem: `${name} is already at 0 Health.` };
  const result = damagePreview(now, ctx, input) as Exclude<
    ReturnType<typeof damagePreview>,
    EnemyRefusal
  >;
  const why = result.parts.length ? ` (${result.parts.join('; ')})` : '';
  const text = `${name}: ${input.amount} damage → ${result.taken} taken, ${result.before} → ${result.after}${why}`;
  if (result.after > 0) return update(now, ctx, { ...h, health: result.after }, `${text}.`);
  if (!input.zero) {
    return {
      kind: 'problem',
      changed: true,
      problem: `${name}'s Health changed meanwhile: this damage now takes it to 0. Check it and try again.`,
    };
  }
  if (input.zero === 'remove')
    return { kind: 'remove', summary: `${text}. Removed from the order.` };
  const state: EnemyState = input.zero;
  return update(now, ctx, { ...h, health: 0, state }, `${text}. Kept in the order as ${state}.`);
}

/** Healing (never above the maximum); above 0 an enemy is alive again (the mark goes). */
export function healUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  amount: number,
): EnemyUpdate | EnemyRefusal {
  const name = now.details.name;
  if (!Number.isInteger(amount) || amount < 1 || amount > 10000) {
    return { kind: 'problem', problem: 'Enter healing from 1 to 10000.' };
  }
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  const result = healEnemy(h.health, h.maxHealth, amount);
  if (!result.healed) return { kind: 'problem', problem: `${name} is already at full Health.` };
  const back = h.state !== 'alive' ? ` (no longer ${h.state})` : '';
  return update(
    now,
    ctx,
    { ...h, health: result.after, state: 'alive' },
    `${name} healed ${result.healed}: ${result.before} → ${result.after}${back}.`,
  );
}

/** Adds a condition (the caller checked immunities with conditionProblem). */
export function addConditionUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  condition: { id: ConditionId; source: string | null; duration: string | null },
  conditionName: string,
): EnemyUpdate | EnemyRefusal {
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  if (h.conditions.length >= ENEMY_CONDITIONS_MAX) {
    return { kind: 'problem', problem: `At most ${ENEMY_CONDITIONS_MAX} conditions on one enemy.` };
  }
  const clean = (t: string | null) => {
    const x = (t ?? '').trim().slice(0, CONDITION_LABEL_MAX);
    return x || null;
  };
  const added: AddedCondition = {
    id: condition.id,
    source: clean(condition.source),
    duration: clean(condition.duration),
  };
  return update(
    now,
    ctx,
    { ...h, conditions: [...h.conditions, added] },
    `${now.details.name} is ${conditionName.toLowerCase()}${added.duration ? ` (${added.duration})` : ''}.`,
  );
}

/** Removes the condition at `index` (if it is still the same one). */
export function removeConditionUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  index: number,
  id: ConditionId,
  conditionName: string,
): EnemyUpdate | EnemyRefusal {
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  const at = h.conditions[index]?.id === id ? index : h.conditions.findIndex((c) => c.id === id);
  if (at < 0)
    return {
      kind: 'problem',
      problem: `${now.details.name} isn't ${conditionName.toLowerCase()} any more.`,
    };
  return update(
    now,
    ctx,
    { ...h, conditions: h.conditions.filter((_, i) => i !== at) },
    `${now.details.name} is no longer ${conditionName.toLowerCase()}.`,
  );
}

/** Why an enemy can't act (pay a cost), or null: at 0 Health, a condition, or Collapsed. */
export function enemyCantAct(
  h: EnemyHealth,
  pools: Pick<CreaturePools, 'collapsed'>,
  rules: readonly ConditionRule[],
): string | null {
  if (h.state === 'dead') return "Dead: it can't act";
  const ids = withCollapsed(
    h.conditions.map((c) => c.id),
    pools.collapsed,
  );
  if (h.state === 'unconscious') ids.push('unconscious');
  return actProblem(ids, rules)?.replace("you can't act", "it can't act") ?? null;
}

/**
 * Magicka or fatigue spent, restored, regained or paid. Players learn only whether it is
 * Collapsed (also while hidden), never a number or a band.
 */
export function poolUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  block: PoolBlock,
  change: PoolChange,
  rules: readonly ConditionRule[],
): EnemyUpdate | EnemyRefusal {
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  const cantAct = enemyCantAct(h, poolsOf(block, now.details), rules);
  const result = changePool(block, now.details, change, cantAct);
  if ('problem' in result) return { kind: 'problem', problem: result.problem };
  const u = update(now, ctx, h, result.text);
  return u.kind === 'update'
    ? {
        ...u,
        details: { ...u.details, ...result.spent },
        entry: { ...u.entry, collapsed: result.pools.collapsed },
      }
    : u;
}

/** Reveal (the real name, the conditions and the colour become public) or hide. */
export function revealUpdate(
  now: EnemyNow,
  ctx: EnemyContext,
  revealed: boolean,
): EnemyUpdate | EnemyRefusal {
  const h = healthOf(now, ctx);
  if ('kind' in h) return h;
  const name = now.details.name;
  const u = update(
    now,
    ctx,
    h,
    revealed ? `Players now see ${name}.` : `${name} is hidden from players again.`,
    revealed,
  );
  return u.kind === 'update' ? { ...u, entry: { ...u.entry, name: revealed ? name : null } } : u;
}

/** The DM's line for an enemy's Health on the screen: "37 / 45 · Hurt". */
export function healthLine(h: EnemyHealth): string {
  return `${h.health} / ${h.maxHealth} · ${healthWords(healthBar(h.health, h.maxHealth), h.state)}`;
}
