/**
 * Conditions (Basic Rules, Conditions): which are on the character, and what the sheet
 * enforces. Pure.
 *
 * - The player adds and removes conditions; some come on their own and aren't saved:
 *   Fatigue 0 is Collapsed (and so Prone), Health 0 is Unconscious (and so Paralyzed and
 *   Prone); Boots of Blinding Speed blind while worn.
 * - Enforced: Unconscious, Paralyzed, Stunned and Collapsed can't act (attacks, casting,
 *   checks, powers, scrolls, items); Unconscious, Paralyzed and Stunned automatically fail
 *   Strength and Agility saves; Silenced can't cast spells (scrolls, enchanted items and
 *   potions still work).
 * - Advantage and disadvantage from conditions are suggested for each roll: rules/roll-mode.ts.
 */
import { AddedCondition, AttributeId, CONDITION_IDS, ConditionId, ConditionRule } from '../models';

export type ConditionSource = 'player' | 'fatigue' | 'health' | 'item';

export interface ActiveCondition {
  id: ConditionId;
  source: ConditionSource;
  /** What the player typed when adding it; null for automatic ones. */
  from: string | null;
  duration: string | null;
}

/** Conditions the player can't add by hand: they follow from Fatigue / Health 0. */
const FROM_FATIGUE: ConditionId[] = ['collapsed', 'prone'];
const FROM_HEALTH: ConditionId[] = ['unconscious', 'paralyzed', 'prone'];

/**
 * Every condition on the character, in the book's order. An automatic one is listed once
 * with its cause, even when the player added it too.
 */
export function activeConditions(
  added: readonly AddedCondition[],
  pools: { health: number; fatigue: number },
  /** The worn item that blinds (Boots of Blinding Speed), or null. */
  blindedBy: string | null = null,
): ActiveCondition[] {
  const source = new Map<ConditionId, ConditionSource>();
  for (const { id } of added) source.set(id, 'player');
  if (blindedBy) source.set('blinded', 'item');
  if (pools.fatigue <= 0) for (const id of FROM_FATIGUE) source.set(id, 'fatigue');
  if (pools.health <= 0) for (const id of FROM_HEALTH) source.set(id, 'health');
  return CONDITION_IDS.filter((id) => source.has(id)).map((id) => {
    const by = source.get(id)!;
    const own = by === 'player' ? added.find((c) => c.id === id) : undefined;
    const from = by === 'item' ? blindedBy : (own?.source ?? null);
    return { id, source: by, from, duration: own?.duration ?? null };
  });
}

/** In this order, the first one found names the reason. */
const CANT_ACT: ConditionId[] = ['unconscious', 'paralyzed', 'stunned', 'collapsed'];
const FAIL_STR_AGI: ConditionId[] = ['unconscious', 'paralyzed', 'stunned'];

function nameOf(id: ConditionId, rules: readonly ConditionRule[]): string {
  return rules.find((r) => r.id === id)?.name ?? id;
}

/** Why the character can't act (attack, cast, check, use powers or items), or null. */
export function actProblem(
  ids: readonly ConditionId[],
  rules: readonly ConditionRule[],
): string | null {
  const id = CANT_ACT.find((c) => ids.includes(c));
  return id ? `${nameOf(id, rules)}: you can't act` : null;
}

/** Why spells can't be cast (Silenced), or null. Scrolls and items aren't spells. */
export function castBlock(
  ids: readonly ConditionId[],
  rules: readonly ConditionRule[],
): string | null {
  return ids.includes('silenced') ? `${nameOf('silenced', rules)}: you can't cast spells` : null;
}

/** Why this saving throw fails automatically, or null. */
export function saveAutoFail(
  ids: readonly ConditionId[],
  attribute: AttributeId,
  rules: readonly ConditionRule[],
): string | null {
  if (attribute !== 'strength' && attribute !== 'agility') return null;
  const id = FAIL_STR_AGI.find((c) => ids.includes(c));
  if (!id) return null;
  const name = attribute === 'strength' ? 'Strength' : 'Agility';
  return `${nameOf(id, rules)}: ${name} saving throws fail automatically`;
}

/** Reminders for checks: what the sheet can't decide. */
export function checkNotes(ids: readonly ConditionId[]): string[] {
  return ids.includes('blinded') ? ['Blinded: checks that need sight fail automatically'] : [];
}
