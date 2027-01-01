/**
 * Magicka and fatigue of everything with a stat block (enemies, NPCs, players' creatures), pure.
 * Bestiary (p. 6): "a creature casts the listed spells ... paying the listed magicka" and
 * "Creatures follow the same fatigue bands", so the bands are the characters' (fatigue.ts).
 *
 * Only what was spent is stored (missing = full); the maximum is always the stat block's. Nothing
 * is paid by itself: the DM or the player presses a cost button, or types an amount. Turns are
 * never counted: "Regain" is pressed by hand.
 */
import { AttributeId, ConditionId, FatigueBandName } from '../models';
import { exhaustedProblem } from './exertions';
import { fatigueBand, fatigueBandModifier, fatigueRegen } from './fatigue';
import type { StatCost } from './stat-block-costs';

export type PoolId = 'magicka' | 'fatigue';

/** What is stored: on an enemy's DM-only details, and on a CreatureEffect. */
export interface SpentPools {
  magickaSpent?: number;
  fatigueSpent?: number;
}

/** The stat block's part that matters here (campaigns/stat-block.ts EnemyBlock). */
export interface PoolBlock {
  /** "60", "unlimited while the Heart beats", or null: none. */
  magicka: string | null;
  fatigue: number;
  attributes: readonly { id: AttributeId; mod: number }[];
}

export interface PoolValue {
  current: number;
  max: number;
}

export interface CreaturePools {
  /** Null: no magicka, or unlimited (`unlimited` has the book's words). */
  magicka: PoolValue | null;
  unlimited: string | null;
  fatigue: PoolValue;
  band: FatigueBandName;
  /** What the band adds to every d20 roll but initiative; null while Collapsed. */
  modifier: number | null;
  collapsed: boolean;
  /** Fatigue regained at the end of a turn: 1 + Endurance mod, at least 1. */
  regain: number;
}

/** The magicka that can be tracked, or null (none, or unlimited). */
export function maxMagickaOf(block: Pick<PoolBlock, 'magicka'>): number | null {
  return block.magicka !== null && /^\d+$/.test(block.magicka) ? Number(block.magicka) : null;
}

const left = (max: number, spent: number | undefined): PoolValue => ({
  current: Math.min(max, Math.max(0, max - (spent ?? 0))),
  max,
});

export function poolsOf(block: PoolBlock, spent: SpentPools): CreaturePools {
  const magicka = maxMagickaOf(block);
  const fatigue = left(block.fatigue, spent.fatigueSpent);
  const band = fatigueBand(fatigue.current, fatigue.max);
  return {
    magicka: magicka === null ? null : left(magicka, spent.magickaSpent),
    unlimited: magicka === null ? block.magicka : null,
    fatigue,
    band,
    modifier: fatigueBandModifier(band),
    collapsed: band === 'Collapsed',
    regain: fatigueRegen(block.attributes.find((a) => a.id === 'endurance')?.mod ?? 0, 'Light'),
  };
}

/** The conditions with what 0 fatigue brings: Collapsed, and so Prone. Never saved. */
export function withCollapsed(ids: readonly ConditionId[], collapsed: boolean): ConditionId[] {
  return collapsed ? [...new Set<ConditionId>([...ids, 'collapsed', 'prone'])] : [...ids];
}

export type PoolChange =
  | { kind: 'spend' | 'restore'; pool: PoolId; amount: number }
  | { kind: 'regain' }
  | { kind: 'pay'; cost: StatCost };

export type PoolResult =
  | {
      /** The one field that changes. */
      spent: SpentPools;
      pools: CreaturePools;
      /** "Fireball: 7 magicka paid (13 → 6)". */
      text: string;
    }
  | { problem: string };

/** Why a cost can't be paid now, or null. `cantAct`: "Stunned: it can't act". */
export function costProblem(
  cost: StatCost,
  pools: CreaturePools,
  cantAct: string | null,
): string | null {
  if (cantAct) return cantAct;
  const tired = cost.block ? exhaustedProblem(pools.band) : null;
  if (tired) return tired;
  const pool = pools[cost.pool];
  if (!pool) return `It has no ${cost.pool} to pay with`;
  if (cost.amount > pool.current) {
    return `Not enough ${cost.pool} for ${cost.label} (needs ${cost.amount}, ${pool.current} left)`;
  }
  return null;
}

/** One change on the values as they are now. Never below 0 or above the maximum. */
export function changePool(
  block: PoolBlock,
  spent: SpentPools,
  change: PoolChange,
  cantAct: string | null = null,
): PoolResult {
  const pools = poolsOf(block, spent);
  const id: PoolId =
    change.kind === 'pay' ? change.cost.pool : change.kind === 'regain' ? 'fatigue' : change.pool;
  const pool = pools[id];
  if (!pool) return { problem: `It has no ${id} to track` };
  const { current, max } = pool;

  const done = (after: number, text: string): PoolResult => {
    const next: SpentPools =
      id === 'magicka' ? { magickaSpent: max - after } : { fatigueSpent: max - after };
    const now = poolsOf(block, { ...spent, ...next });
    const down =
      now.collapsed === pools.collapsed
        ? ''
        : now.collapsed
          ? ': it collapses'
          : ': no longer collapsed';
    return { spent: next, pools: now, text: `${text} (${current} → ${after})${down}` };
  };

  if (change.kind === 'pay') {
    const { cost } = change;
    const problem = costProblem(cost, pools, cantAct);
    if (problem) return { problem: `${problem}. Nothing was paid.` };
    return done(current - cost.amount, `${cost.label}: ${cost.amount} ${id} paid`);
  }
  const amount = change.kind === 'regain' ? pools.regain : change.amount;
  if (!Number.isInteger(amount) || amount < 1 || amount > 10000) {
    return { problem: 'Enter a whole number from 1 to 10000' };
  }
  if (change.kind === 'spend') {
    if (amount > current) {
      return { problem: `Only ${current} ${id} left: nothing was spent` };
    }
    return done(current - amount, `${amount} ${id} spent`);
  }
  const after = Math.min(max, current + amount);
  if (after === current) return { problem: `Already at full ${id}` };
  const verb = change.kind === 'regain' ? 'regained' : 'restored';
  return done(after, `${after - current} ${id} ${verb}`);
}

/** "Fatigue +1 on d20 rolls". */
export function bandText(pools: Pick<CreaturePools, 'modifier'>): string {
  const m = pools.modifier;
  if (m === null) return "It is prone and can't act until it has at least 1 fatigue";
  return `Fatigue ${m < 0 ? m : `+${m}`} on d20 rolls`;
}

/** One line: "Magicka 41 / 60 · Fatigue 9 / 12 · Steady". */
export function poolsLine(pools: CreaturePools): string {
  const magicka = pools.magicka
    ? `Magicka ${pools.magicka.current} / ${pools.magicka.max} · `
    : pools.unlimited
      ? `Magicka ${pools.unlimited} · `
      : '';
  return `${magicka}Fatigue ${pools.fatigue.current} / ${pools.fatigue.max} · ${pools.band}`;
}
