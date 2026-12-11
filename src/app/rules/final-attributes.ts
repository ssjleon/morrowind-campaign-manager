import { AttributeId, AttributeScoreImprovement, AttributeScores, Modifier } from '../models';

/** Attribute scores range from 1 to 30 (Basic Rules, "Determining your attribute scores"). */
export const ATTRIBUTE_MIN = 1;
export const ATTRIBUTE_MAX = 30;

/** The favored attribute bonus: +1 to each of the class's two favored attributes. */
export const FAVORED_BONUS = 1;

/** The sum of every `attribute` modifier for one attribute (race for the sex, birthsign). */
export function attributeBonus(modifiers: Modifier[], attribute: AttributeId): number {
  return modifiers.reduce(
    (sum, m) => (m.type === 'attribute' && m.attribute === attribute ? sum + m.value : sum),
    0,
  );
}

/**
 * What attribute score improvements add to one attribute: +2 for a single, +1 to each of a
 * pair. Only those taken at or below `level` count.
 */
export function improvementBonus(
  improvements: readonly AttributeScoreImprovement[],
  attribute: AttributeId,
  level: number,
): number {
  return improvements.reduce((sum, asi) => {
    if (asi.level > level) return sum;
    if (asi.kind === 'single') return asi.attribute === attribute ? sum + 2 : sum;
    return asi.attributes.includes(attribute) ? sum + 1 : sum;
  }, 0);
}

/**
 * One final attribute score: the rolled base, plus race and birthsign bonuses (`modifiers`),
 * plus 1 if the class favors it, plus attribute score improvements (`asi`), kept within 1-30.
 */
export function finalAttribute(
  base: number,
  attribute: AttributeId,
  modifiers: Modifier[],
  favored: readonly AttributeId[],
  asi = 0,
): number {
  const favoredBonus = favored.includes(attribute) ? FAVORED_BONUS : 0;
  const score = base + attributeBonus(modifiers, attribute) + favoredBonus + asi;
  return Math.min(ATTRIBUTE_MAX, Math.max(ATTRIBUTE_MIN, score));
}

/** finalAttribute() for all eight attributes, with the improvements taken up to `level`. */
export function finalAttributes(
  base: AttributeScores,
  modifiers: Modifier[],
  favored: readonly AttributeId[],
  improvements: readonly AttributeScoreImprovement[] = [],
  level = 1,
): AttributeScores {
  const entries = Object.entries(base) as [AttributeId, number][];
  return Object.fromEntries(
    entries.map(([attribute, score]) => [
      attribute,
      finalAttribute(
        score,
        attribute,
        modifiers,
        favored,
        improvementBonus(improvements, attribute, level),
      ),
    ]),
  ) as AttributeScores;
}

/**
 * The normal scores (no damage or Fortify) at every level from 1 to `level`: index 0 is
 * level 1, index i level i + 1, each with the improvements taken at or before it. Health and
 * magicka add each level's own scores (an increase never reaches back to earlier levels).
 */
export function attributesByLevel(
  base: AttributeScores,
  modifiers: Modifier[],
  favored: readonly AttributeId[],
  improvements: readonly AttributeScoreImprovement[],
  level: number,
): AttributeScores[] {
  return Array.from({ length: Math.max(1, level) }, (_, i) =>
    finalAttributes(base, modifiers, favored, improvements, i + 1),
  );
}
