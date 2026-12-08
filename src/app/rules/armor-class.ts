import {
  ArmorSlot,
  ArmorType,
  AttributeId,
  EncumbranceTierName,
  FightingStyle,
  Modifier,
  UnarmoredDefense,
} from '../models';

/**
 * One piece of armor the character is wearing. Pairs are listed once per piece,
 * so a full set has two pauldron entries and two gauntlet entries.
 */
export interface WornArmorPiece {
  slot: ArmorSlot;
  type: ArmorType;
  armorPoints: number;
}

export interface ArmorClassInput {
  pieces: WornArmorPiece[];
  /** Attribute modifiers (not scores), after race and birthsign bonuses. */
  attributeMods: Record<AttributeId, number>;
  /** The flat AC of the shield held, if any. */
  shieldAc?: number;
  /** Race and birthsign modifiers (raceModifiers() plus the birthsign's list). */
  modifiers?: Modifier[];
  encumbrance?: EncumbranceTierName;
  /** The class's no-armor AC feature (Barbarian Hide of the Wild, Monk Unarmored Defense). */
  unarmoredDefense?: UnarmoredDefense;
  /** The character's Fighting Style; only styles with an `acBonus` change AC. */
  fightingStyle?: FightingStyle;
}

/** The armor type that decides AC, or 'Unarmored' when no armor is worn. */
export type EffectiveArmorType = ArmorType | 'Unarmored';

/** Heavy > Medium > Light, for the heavier-pieces rule. */
const TYPE_WEIGHT: Record<ArmorType, number> = { Light: 1, Medium: 2, Heavy: 3 };

/** The racial skill whose bonus adds flat AC for each armor type. */
const ARMOR_SKILL: Record<EffectiveArmorType, string> = {
  Light: 'Light Armor',
  Medium: 'Medium Armor',
  Heavy: 'Heavy Armor',
  Unarmored: 'Unarmored',
};

/** Total armor points of every piece worn. */
export function totalArmorPoints(pieces: WornArmorPiece[]): number {
  return pieces.reduce((sum, piece) => sum + piece.armorPoints, 0);
}

/** Armor bonus: total armor points / 10, rounded down. */
export function armorBonus(armorPoints: number): number {
  return Math.floor(armorPoints / 10);
}

/**
 * True when more than half of the armor points come from pieces of a heavier type
 * than the cuirass. Always false without a cuirass (the rule compares to the cuirass).
 */
export function hasHeavierPieces(pieces: WornArmorPiece[]): boolean {
  const cuirass = pieces.find((p) => p.slot === 'cuirass');
  if (!cuirass) return false;
  const heavier = pieces.filter((p) => TYPE_WEIGHT[p.type] > TYPE_WEIGHT[cuirass.type]);
  return totalArmorPoints(heavier) * 2 > totalArmorPoints(pieces);
}

/**
 * Pays 1 fatigue each combat round you move or attack: the cuirass is Heavy,
 * or more than half of the armor points come from Heavy pieces.
 */
export function paysHeavyArmorFatigue(pieces: WornArmorPiece[]): boolean {
  const cuirass = pieces.find((p) => p.slot === 'cuirass');
  if (cuirass?.type === 'Heavy') return true;
  const heavy = pieces.filter((p) => p.type === 'Heavy');
  return totalArmorPoints(heavy) * 2 > totalArmorPoints(pieces);
}

/**
 * The character's armor class.
 *
 * Unarmored: 10 + Speed mod + shield + racial Unarmored bonus.
 * Armored: 10 + governing mod + armor bonus + shield + racial armor bonus, where
 * - the armor type is the cuirass's type, or without a cuirass the type of the piece
 *   with the most armor points (on a tie between types, the higher governing mod);
 * - Light uses Agility, Medium and Heavy use Endurance;
 * - with heavier pieces (see hasHeavierPieces) the lower of Agility and Endurance is used;
 * - only the racial bonus for that armor type counts (e.g. Nord Heavy Armor +1).
 *
 * Heavy and Overloaded encumbrance give -1 to Agility where it adds to AC, once.
 * The Thief's acAttributeAgain adds its attribute mod again while wearing its armor type;
 * that second addition does not take the encumbrance penalty again.
 *
 * Class features (Classes book):
 * - unarmoredDefense: with no armor, add that attribute's mod as well (Barbarian: Endurance,
 *   shield allowed; Monk: Agility, only without a shield).
 * - Fighting Style: Sword and Board +1 while holding a shield; Skirmisher +1 in light or no armor.
 */
export function armorClass(input: ArmorClassInput): number {
  const { pieces, shieldAc = 0, modifiers = [], encumbrance, unarmoredDefense } = input;
  const hasShield = shieldAc > 0;
  const styleBonus = (type: EffectiveArmorType) => {
    const bonus = input.fightingStyle?.acBonus;
    if (!bonus) return 0;
    if (bonus.when === 'shield') return hasShield ? bonus.value : 0;
    return type === 'Light' || type === 'Unarmored' ? bonus.value : 0;
  };

  const agilityPenalty = encumbrance === 'Heavy' || encumbrance === 'Overloaded' ? 1 : 0;
  const mod = (attribute: AttributeId) =>
    input.attributeMods[attribute] - (attribute === 'agility' ? agilityPenalty : 0);

  const racialBonus = (type: EffectiveArmorType) =>
    modifiers.reduce(
      (sum, m) => (m.type === 'skill' && m.skill === ARMOR_SKILL[type] ? sum + m.value : sum),
      0,
    );
  const attributeAgain = (type: ArmorType) =>
    modifiers.reduce(
      (sum, m) =>
        // The raw mod: the encumbrance penalty already applied once, to the first addition.
        m.type === 'acAttributeAgain' && m.armorType === type
          ? sum + input.attributeMods[m.attribute]
          : sum,
      0,
    );

  if (pieces.length === 0) {
    const classDefense =
      unarmoredDefense && (unarmoredDefense.shieldAllowed || !hasShield)
        ? mod(unarmoredDefense.attribute)
        : 0;
    return (
      10 +
      mod('speed') +
      classDefense +
      shieldAc +
      racialBonus('Unarmored') +
      styleBonus('Unarmored')
    );
  }

  const governingMod = (type: ArmorType) => mod(type === 'Light' ? 'agility' : 'endurance');
  const type = armorType(pieces, governingMod, racialBonus);
  const attributeMod = hasHeavierPieces(pieces)
    ? Math.min(mod('agility'), mod('endurance'))
    : governingMod(type);

  return (
    10 +
    attributeMod +
    armorBonus(totalArmorPoints(pieces)) +
    shieldAc +
    racialBonus(type) +
    attributeAgain(type) +
    styleBonus(type)
  );
}

/**
 * The armor type that decides AC when at least one piece is worn. Without a cuirass,
 * pieces of different types can tie for the most points: the type with the higher
 * governing mod wins, and if the mods are equal (Medium and Heavy both use Endurance),
 * the one with the higher racial bonus.
 */
function armorType(
  pieces: WornArmorPiece[],
  governingMod: (type: ArmorType) => number,
  racialBonus: (type: ArmorType) => number,
): ArmorType {
  const cuirass = pieces.find((p) => p.slot === 'cuirass');
  if (cuirass) return cuirass.type;

  const most = Math.max(...pieces.map((p) => p.armorPoints));
  const tied = [...new Set(pieces.filter((p) => p.armorPoints === most).map((p) => p.type))];
  const score = (t: ArmorType) => [governingMod(t), racialBonus(t)];
  return tied.reduce((best, t) => {
    const [bestMod, bestRacial] = score(best);
    const [mod, racial] = score(t);
    return mod > bestMod || (mod === bestMod && racial > bestRacial) ? t : best;
  });
}
