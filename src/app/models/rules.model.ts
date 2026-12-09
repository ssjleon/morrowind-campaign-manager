/**
 * public/data/rules.json: core formulas and tables from the Basic Rules.
 * Most formulas are stored as text for display; the rules engine in src/app/rules/
 * implements them as functions.
 */
import { HitDie, Specialization, SourcedFile } from './common';

export interface ProficiencyBonusRow {
  levels: number[];
  bonus: number;
}

export type FatigueBandName = 'Fresh' | 'Steady' | 'Winded' | 'Weary' | 'Collapsed';

/**
 * A fatigue band. Bands give their range either as percentages of max fatigue
 * (`minPercent` inclusive or `minPercentExclusive`, up to `maxPercent`)
 * or, for Collapsed, as an exact number of `points`.
 */
export interface FatigueBand {
  name: FatigueBandName;
  minPercent?: number;
  minPercentExclusive?: number;
  maxPercent?: number;
  points?: number;
  /** Bonus or penalty to d20 rolls; null when the band has no modifier (Collapsed). */
  modifier: number | null;
  effect: string;
}

export interface FatigueCost {
  action: string;
  /** A number of points, or text such as "1-3" or "1 per round". */
  cost: number | string;
  note?: string;
}

export interface FatigueRules {
  max: string;
  regenPerRound: string;
  rest: string;
  bands: FatigueBand[];
  /** Worked example: max fatigue plus the [low, high] point range of each band. */
  bandExample: { maxFatigue: number } & Record<FatigueBandName, number[]>;
  costs: FatigueCost[];
  powerAttackCost: Record<string, number>;
}

export type EncumbranceTierName = 'Light' | 'Burdened' | 'Heavy' | 'Overloaded';

/** An encumbrance tier, as a percentage range of carrying capacity. */
export interface EncumbranceTier {
  tier: EncumbranceTierName;
  minPercent?: number;
  minPercentExclusive?: number;
  maxPercent?: number;
  /** Change to fatigue regained per round; null means no regeneration at all. */
  fatigueRegen: number | null;
  effects: string;
}

export interface ArmorClassExample {
  description: string;
  armorPoints: number;
  armorBonus: number;
  ac: number;
}

export interface RulesData extends SourcedFile {
  attributeModifier: string;
  attributeGeneration: string;
  attributeScoreImprovement: { levels: number[]; choice: string };
  proficiencyBonus: ProficiencyBonusRow[];
  specializationHitDie: Record<Specialization, HitDie>;
  health: { level1: string; perLevel: string; shortRest: string; longRest: string };
  magicka: {
    level1: string;
    perLevel: string;
    percentBonuses: string;
    example: string;
    longRest: string;
    shortRest: string;
  };
  fatigue: FatigueRules;
  movement: { base: number; perSpeedMod: number; formula: string; sprint: string };
  carryingCapacity: string;
  encumbrance: EncumbranceTier[];
  armorClass: {
    armored: string;
    unarmored: string;
    armorBonus: string;
    armorPoints: string;
    armorType: string;
    noCuirass: string;
    heavierPieces: string;
    heavyArmorFatigue: string;
    examples: ArmorClassExample[];
  };
  initiative: string;
  attackRoll: string;
  spellHitRoll: string;
  spellSaveDC: string;
  critical: { natural20: string; keen: string; natural1: string };
  damageMultipliers: {
    immunity: number;
    resistance: number;
    weakness: number;
    criticalWeakness: number;
  };
  rests: { short: string; long: string };
  classLevels: { classFeatures: number[]; subclassFeatures: number[]; asiOnly: number[] };
  levelling: string;
  conditionsRule: string;
  /** Basic Rules, Conditions: in the book's order and wording. */
  conditions: ConditionRule[];
}

export const CONDITION_IDS = [
  'blinded',
  'calmed',
  'charmed',
  'collapsed',
  'commanded',
  'frenzied',
  'frightened',
  'invisible',
  'paralyzed',
  'prone',
  'silenced',
  'stunned',
  'unconscious',
] as const;
export type ConditionId = (typeof CONDITION_IDS)[number];

export interface ConditionRule {
  id: ConditionId;
  name: string;
  text: string;
}
