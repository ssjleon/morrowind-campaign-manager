import type { Durability } from './durability';
import {
  ArmorSlot,
  ArmorType,
  AttributeId,
  EncumbranceTierName,
  FightingStyle,
  Modifier,
  RollPart,
  UnarmoredDefense,
} from '../models';
import { ATTRIBUTE_ABBR, sumParts, withoutZeros } from './roll-parts';

/**
 * One piece of armor the character is wearing. Pairs are listed once per piece,
 * so a full set has two pauldron entries and two gauntlet entries.
 */
export interface WornArmorPiece {
  slot: ArmorSlot;
  type: ArmorType;
  armorPoints: number;
  /** The item's name, for the AC breakdown (not used by the rules). */
  name?: string;
  /** Its durability, for the AC breakdown (not used by the rules); null when it has none. */
  durability?: Durability | null;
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
  /** Fortify AC effects the player added (e.g. Dragonskin +4), summed. */
  effects?: number;
  /** Class feature bonuses (Armor Training +1, Dragonskin +4...), labelled by feature. */
  extra?: RollPart[];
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
  return sumParts(armorClassParts(input));
}

/**
 * armorClass() as a labelled breakdown, for the AC shield's tooltip: "Base 10 + Agi 2 +
 * Armor 3 + Shield 1 ...". Parts that add nothing are left out (but Base and the attribute
 * mod always show).
 */
export function armorClassParts(input: ArmorClassInput): RollPart[] {
  const { pieces, shieldAc = 0, modifiers = [], encumbrance, unarmoredDefense } = input;
  const effects = { label: 'Effects', value: input.effects ?? 0 };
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
    return withoutZeros(
      [
        { label: 'Base', value: 10 },
        { label: 'Spd', value: mod('speed') },
        {
          label: unarmoredDefense
            ? `Unarmored defense (${ATTRIBUTE_ABBR[unarmoredDefense.attribute]})`
            : 'Class',
          value: classDefense,
        },
        { label: 'Shield', value: shieldAc },
        { label: 'Racial', value: racialBonus('Unarmored') },
        { label: 'Fighting style', value: styleBonus('Unarmored') },
        effects,
        ...(input.extra ?? []),
      ],
      ['Base', 'Spd'],
    );
  }

  const governingMod = (type: ArmorType) => mod(type === 'Light' ? 'agility' : 'endurance');
  const type = armorType(pieces, governingMod, racialBonus);
  const heavier = hasHeavierPieces(pieces);
  const attribute: AttributeId = heavier
    ? mod('agility') <= mod('endurance')
      ? 'agility'
      : 'endurance'
    : type === 'Light'
      ? 'agility'
      : 'endurance';
  const attributeLabel = ATTRIBUTE_ABBR[attribute];

  return withoutZeros(
    [
      { label: 'Base', value: 10 },
      { label: attributeLabel, value: mod(attribute) },
      { label: `${type} armor`, value: armorBonus(totalArmorPoints(pieces)) },
      { label: 'Shield', value: shieldAc },
      { label: 'Racial', value: racialBonus(type) },
      { label: 'Birthsign', value: attributeAgain(type) },
      { label: 'Fighting style', value: styleBonus(type) },
      effects,
      ...(input.extra ?? []),
    ],
    ['Base', attributeLabel],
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
