import { AttributeId, AttributeScores, Modifier } from '../models';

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
 * One final attribute score: the rolled base, plus race and birthsign bonuses (`modifiers`),
 * plus 1 if the class favors it, kept within 1-30.
 */
export function finalAttribute(
  base: number,
  attribute: AttributeId,
  modifiers: Modifier[],
  favored: readonly AttributeId[],
): number {
  const favoredBonus = favored.includes(attribute) ? FAVORED_BONUS : 0;
  const score = base + attributeBonus(modifiers, attribute) + favoredBonus;
  return Math.min(ATTRIBUTE_MAX, Math.max(ATTRIBUTE_MIN, score));
}

/** finalAttribute() for all eight attributes. */
export function finalAttributes(
  base: AttributeScores,
  modifiers: Modifier[],
  favored: readonly AttributeId[],
): AttributeScores {
  const entries = Object.entries(base) as [AttributeId, number][];
  return Object.fromEntries(
    entries.map(([attribute, score]) => [
      attribute,
      finalAttribute(score, attribute, modifiers, favored),
    ]),
  ) as AttributeScores;
}
