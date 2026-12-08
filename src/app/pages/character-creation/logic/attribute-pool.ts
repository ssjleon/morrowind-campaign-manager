import { AttributeDiceSet, AttributeId, DraftAttribute } from '../../../models';
import { attributeSetScore } from '../../../rules/dice';
import { isValidRoll, rollRange } from '../../../rules/rolls';

/**
 * Pure functions for the Attributes step. The scores are a map from attribute to
 * DraftAttribute; a missing key means "not assigned yet". Each returns a new map.
 *
 * Two ways to fill an attribute, which can be mixed:
 * - a set from the in-app pool (method 'rolled'), each set used at most once;
 * - a number the player typed (method 'manual'), e.g. from physical dice.
 */
export type DraftAttributes = Partial<Record<AttributeId, DraftAttribute>>;

/** A copy without the attribute (if any) that uses pool set `poolIndex`. */
function withoutPoolIndex(scores: DraftAttributes, poolIndex: number): DraftAttributes {
  return Object.fromEntries(
    Object.entries(scores).filter(
      ([, s]) => !(s?.method === 'rolled' && s.poolIndex === poolIndex),
    ),
  ) as DraftAttributes;
}

/**
 * Puts pool set `poolIndex` on `attribute`. If another attribute was using that set, it
 * becomes unassigned (the set moves), so a set is never used twice.
 */
export function assignPooled(
  scores: DraftAttributes,
  pool: AttributeDiceSet[],
  attribute: AttributeId,
  poolIndex: number,
): DraftAttributes {
  const set = pool[poolIndex];
  if (!set) throw new RangeError(`assignPooled: no pool set ${poolIndex}`);
  const next = withoutPoolIndex(scores, poolIndex);
  next[attribute] = { method: 'rolled', value: attributeSetScore(set), poolIndex };
  return next;
}

/**
 * The player typed a score. It replaces whatever the attribute had, which frees its pool
 * set if it had one. Out-of-range numbers are kept (so the field shows what was typed)
 * and reported by attributeProblems().
 */
export function setManual(
  scores: DraftAttributes,
  attribute: AttributeId,
  value: number,
): DraftAttributes {
  return { ...scores, [attribute]: { method: 'manual', value } };
}

/** Back to unassigned (e.g. the player cleared the field). */
export function clearAttribute(scores: DraftAttributes, attribute: AttributeId): DraftAttributes {
  const next = { ...scores };
  delete next[attribute];
  return next;
}

/** Indexes of pool sets no attribute is using, in pool order. */
export function unusedPoolIndexes(scores: DraftAttributes, pool: AttributeDiceSet[]): number[] {
  const used = new Set(
    Object.values(scores).flatMap((s) => (s?.method === 'rolled' ? [s.poolIndex] : [])),
  );
  return pool.map((_, i) => i).filter((i) => !used.has(i));
}

/** The pool set an attribute uses, or null if it is unassigned or typed. */
export function poolIndexOf(scores: DraftAttributes, attribute: AttributeId): number | null {
  const score = scores[attribute];
  return score?.method === 'rolled' ? score.poolIndex : null;
}

/** Drops every rolled score and keeps the typed ones: used when the pool is rerolled. */
export function withoutRolled(scores: DraftAttributes): DraftAttributes {
  return Object.fromEntries(
    Object.entries(scores).filter(([, s]) => s?.method === 'manual'),
  ) as DraftAttributes;
}

export function rolledCount(scores: DraftAttributes): number {
  return Object.values(scores).filter((s) => s?.method === 'rolled').length;
}

/**
 * What is wrong with the scores, as messages; empty when every attribute has a valid
 * score and no pool set is used twice.
 */
export function attributeProblems(
  scores: DraftAttributes,
  pool: AttributeDiceSet[] | null,
  attributes: AttributeId[],
): string[] {
  const problems: string[] = [];
  const missing = attributes.filter((a) => !scores[a]);
  if (missing.length === 1) problems.push('Give a score to 1 more attribute.');
  else if (missing.length > 1) problems.push(`Give a score to ${missing.length} more attributes.`);

  const badManual = attributes.filter((a) => {
    const s = scores[a];
    return s?.method === 'manual' && !isValidRoll('attribute', s.value);
  });
  if (badManual.length) problems.push('Typed scores must be whole numbers from 3 to 18.');

  const seen = new Set<number>();
  let badPool = false;
  for (const a of attributes) {
    const s = scores[a];
    if (s?.method !== 'rolled') continue;
    const set = pool?.[s.poolIndex];
    if (!set || seen.has(s.poolIndex) || attributeSetScore(set) !== s.value) badPool = true;
    seen.add(s.poolIndex);
  }
  if (badPool) problems.push('A rolled score is used twice or no longer matches the roll.');

  return problems;
}

/**
 * What a screen reader says for one rolled score card, e.g.
 * "Score 15: dice 6, 6, 3, dropped 2; unused" or "...; used for Strength".
 */
export function poolSetLabel(set: AttributeDiceSet, usedFor: string | null): string {
  const kept = set.dice.filter((_, i) => i !== set.dropped);
  const dropped = set.dice[set.dropped];
  const use = usedFor ? `used for ${usedFor}` : 'unused';
  return `Score ${attributeSetScore(set)}: dice ${kept.join(', ')}, dropped ${dropped}; ${use}`;
}

/**
 * What the Score field holds while the player types:
 * - 'empty': nothing (the attribute is cleared);
 * - 'valid': a whole number 3-18, saved straight away;
 * - 'partial': a "1" that may still become 10-18, kept in the field but not saved yet;
 * - 'rejected': anything else (e.g. 0, 2, 19, 25), which the field refuses to show.
 */
export type ScoreText = 'empty' | 'partial' | 'valid' | 'rejected';

export function classifyScoreText(text: string): ScoreText {
  if (text === '') return 'empty';
  if (!/^[1-9]\d*$/.test(text)) return 'rejected'; // digits only, no leading zero
  if (isValidRoll('attribute', Number(text))) return 'valid';
  const { min, max } = rollRange('attribute');
  for (let n = min; n <= max; n++) {
    if (String(n).startsWith(text)) return 'partial';
  }
  return 'rejected';
}
