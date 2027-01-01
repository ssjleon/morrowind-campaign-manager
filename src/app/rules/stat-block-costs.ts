/**
 * The magicka and fatigue costs printed in a stat block, read from its texts, pure: "Fireball
 * (7 magicka)", "Costs 1 fatigue", "spend 5 magicka to ...", "use your reaction and 1 fatigue",
 * and Disciplined Breath's "Flurry of Blows: ... (2 fatigue)".
 *
 * Only costs: what a target loses ("the target loses 2 fatigue"), what is regained, and what
 * makes something else cheaper ("Novice spells cost you 1 less magicka", "Sprinting costs you 1
 * fatigue") are not. stat-block-costs.spec.ts reads every stat block and lists both.
 */
import { NamedText } from '../models';
import type { PoolId } from './creature-pools';

export interface StatCost {
  /** What is paid for: "Fireball", "Flurry of Blows". */
  label: string;
  pool: PoolId;
  amount: number;
  /** The Block reaction: not while Weary. */
  block: boolean;
  /** Why it costs nothing: "Conditioned" ("Block costs you no fatigue"); shown without a button. */
  free: string | null;
}

const IN_NAME = /^(.*?) \((\d+) (magicka|fatigue)\b[^)]*\)/;
const SPEND = /\bspend (\d+) (magicka|fatigue)\b/i;
const COSTS = /(?:^|\. )Costs (\d+) (magicka|fatigue)\b/;
const REACTION = /\buse your reaction and (\d+) (magicka|fatigue)\b/i;
const TECHNIQUE = /(?:^|[.] )([A-Z][A-Za-z' ]+): [^:]*?\((\d+) (magicka|fatigue)\)/g;
const FREE_BLOCK = /\bBlock costs you no fatigue\b/;

/** The costs of one trait, action, reaction or spell, in the order they are printed. */
export function costsOf(item: NamedText, traits: readonly NamedText[] = []): StatCost[] {
  const cost = (label: string, amount: string, pool: string): StatCost => {
    const block = label === 'Block';
    return {
      label,
      pool: pool as PoolId,
      amount: Number(amount),
      block,
      free: (block && traits.find((t) => FREE_BLOCK.test(t.text))?.name) || null,
    };
  };
  const named = IN_NAME.exec(item.name);
  if (named) return [cost(named[1], named[2], named[3])];
  const techniques = [...item.text.matchAll(TECHNIQUE)];
  if (techniques.length) return techniques.map((m) => cost(m[1], m[2], m[3]));
  const m = SPEND.exec(item.text) ?? COSTS.exec(item.text) ?? REACTION.exec(item.text);
  return m ? [cost(item.name, m[1], m[2])] : [];
}
