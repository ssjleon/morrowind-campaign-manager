/**
 * A player's creature spending, restoring, regaining or paying magicka and fatigue, pure: the new
 * play state and one Journal line, or why not. What was spent is stored on the creature in
 * `effects`, like its lost Health.
 */
import { CreatureView } from '../../../campaigns/creatures';
import { ConditionRule, LogKind } from '../../../models';
import { actProblem } from '../../../rules/conditions';
import {
  changePool,
  CreaturePools,
  PoolChange,
  withCollapsed,
} from '../../../rules/creature-pools';
import { withCreature } from '../../../rules/creatures';
import { ActionResult } from './actions';
import { GONE, NO_STATS } from './creature-results';
import { SheetState } from './derive';

const KIND: Record<PoolChange['kind'], LogKind> = {
  pay: 'power',
  spend: 'damage',
  restore: 'restore',
  regain: 'restore',
};

/** "Collapsed: it can't act", or null (a player's creature has no other conditions). */
export function creatureCantAct(
  pools: Pick<CreaturePools, 'collapsed'>,
  rules: readonly ConditionRule[],
): string | null {
  const problem = actProblem(withCollapsed([], pools.collapsed), rules);
  return problem?.replace("you can't act", "it can't act") ?? null;
}

export function creaturePoolResult(
  state: SheetState,
  creature: CreatureView | null,
  change: PoolChange,
  rules: readonly ConditionRule[],
): { result: ActionResult; text: string } {
  const no = (problem: string) => ({ result: { problem }, text: problem });
  if (!creature) return no(GONE);
  if (!creature.stats) return no(NO_STATS);
  const { effect, stats } = creature;
  const cantAct = creatureCantAct(stats.pools, rules);
  const changed = changePool(stats.block, effect, change, cantAct);
  if ('problem' in changed) return no(changed.problem);
  return {
    result: {
      state: { ...state, effects: withCreature(state.effects, effect.id, changed.spent) },
      log: {
        kind: KIND[change.kind],
        text: `${effect.name}: ${changed.text}`,
        detail: null,
        flag: null,
      },
    },
    text: changed.text,
  };
}
