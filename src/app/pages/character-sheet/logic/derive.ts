/**
 * Every number the character sheet shows, worked out with the rules functions from what is
 * saved (the character's choices and play state) and the inventory. Nothing here is
 * stored. Pure: tested without Angular.
 */
import {
  diseaseCheckModes,
  diseaseEffects,
  diseasePlayEffects,
  DiseaseView,
  diseaseView,
  isDiseaseChange,
} from '../../../rules/diseases';
import {
  ArmorData,
  ArmorType,
  AttributeId,
  BoundId,
  CasterTrackName,
  CasterTracks,
  Birthsign,
  Character,
  CharacterClass,
  ConditionId,
  ConditionRule,
  CurrentResources,
  FatigueBandName,
  FeatureAction,
  FeatureCost,
  FeatureDC,
  PlayEffect,
  FeatureKind,
  FeatureReset,
  FeatureResult,
  FeatureWhen,
  FightingStyle,
  FortifyTarget,
  InventoryItem,
  KnownSpell,
  Modifier,
  Race,
  RollPart,
  Shout,
  RulesData,
  Skill,
  SkillsData,
  Spell,
  SpellDamage,
  SpellLevel,
  SpellSchool,
  SpellsData,
  Subclass,
  Weapon,
  WeaponsData,
  WithId,
  WeaponPoison,
} from '../../../models';
import { trainingKnownCount } from '../../../rules/alchemy';
import {
  armorBonus,
  armorClassParts,
  paysHeavyArmorFatigue,
  totalArmorPoints,
  WornArmorPiece,
} from '../../../rules/armor-class';
import {
  ActiveFeature,
  activeFeatures,
  AppliedModifier,
  appliedModifiers,
  automated,
  bonusParts,
  byLevel,
  checkBonuses,
  featureCost,
  featureDuration,
  featureDefenses,
  featureFortifyEffects,
  featureUses,
  FeatureConditions,
  isToggleOn,
  featureModes,
  notesFor,
  ofType,
  saveDCBonuses,
  spellCostParts,
  spellCritWidening,
  shoutDiceBonuses,
  spellMatches,
  upgradedTechniques,
  UsesContext,
  weaponDamageBonuses,
  weaponDamageDice,
  weaponHitBonuses,
  attacksPerAction,
  damageOptionSources,
  DamageOptionSource,
  hasModifier,
  rerollLowFor,
  weaponCritWidening,
  weaponMatches,
  critExtraDieFor,
  PriceDiscount,
  priceDiscountOf,
  unarmedDie,
  whenHolds,
  skillBonuses,
} from '../../../rules/features';
import {
  blindnessCancelledBy,
  isItemEffect,
  itemModifiers,
  itemPlayEffects,
  itemRegenParts,
  ownHitParts,
  WornEnchantment,
  wornEnchantments,
  wornItems,
} from '../../../rules/constant-items';
import {
  DAMAGE_TYPES,
  DamageType,
  Defense,
  NetDefense,
  netDefense,
  Trollkin,
} from '../../../rules/defenses';
import { inTwoHands, isTwoHands, isVersatile, otherHandTaken } from '../../../rules/two-hands';
import { isUnarmed, unarmedStrikes } from '../../../rules/unarmed';
import {
  oncePerLongRest,
  shoutDice,
  shoutKey,
  shoutText,
  VOICE_TEXT,
  voiceAfterShout,
  VoiceState,
  voiceState,
} from '../../../rules/shouts';
import {
  canDualWield,
  EXERTION_BASE_COST,
  EXERTION_LABEL,
  ExertionId,
  exertionCost,
  exertionProblem,
  powerAttackCost,
  shieldBashDice,
} from '../../../rules/exertions';
import { canBeCoated } from '../../../rules/poisons';
import { ammoKind } from '../../../rules/ammunition';
import { Strike, strikeOf } from '../../../rules/strikes';
import {
  critMin,
  damageAttribute,
  weaponDamage,
  weaponHitParts,
  AttackContext,
} from '../../../rules/attacks';
import { attributeModifier } from '../../../rules/attribute-modifier';
import {
  attributeCheckParts,
  bestAttribute,
  initiativeParts,
  passiveParts,
  RollContext,
  savingThrowParts,
  skillCheckParts,
} from '../../../rules/checks';
import { itemSaveDC } from '../../../rules/overcharge';
import { addDice, DamageFormula, formatDamage, parseDice } from '../../../rules/dice-expression';
import { CarryLoad, carryLoad } from '../../../rules/encumbrance';
import { buildCatalog, CatalogIndex, indexCatalog } from '../../../rules/catalog';
import {
  actProblem,
  activeConditions,
  castBlock,
  checkNotes,
  ConditionSource,
  saveAutoFail,
} from '../../../rules/conditions';
import { conditionAttackModes, conditionCheckModes, ModeSource } from '../../../rules/roll-mode';
import { Durability, durabilityOf } from '../../../rules/durability';
import {
  ARMOR_TYPES,
  BOUND,
  BOUND_HIT,
  boundEffects,
  boundEntries,
  boundOfSpell,
  effectiveEquipment,
  GearInUse,
} from '../../../rules/bound';
import { controlsUndead } from '../../../rules/controlled';
import { CreatureOwner, creatureOwner, summonsOf } from '../../../rules/creatures';
import { carriedWeight, entryOf, piecesOf, usableProblem, wornPieces } from '../../../rules/equipment';
import {
  fatigueBand,
  fatigueBandModifier,
  FatigueRecovery,
  fatigueRecovery,
  maxFatigue,
  regenEffects,
} from '../../../rules/fatigue';
import { attributesByLevel, finalAttributes } from '../../../rules/final-attributes';
import { magickaByLevel, maxMagicka } from '../../../rules/magicka';
import { healthByLevel } from '../../../rules/max-health';
import { movementWithLoad } from '../../../rules/movement';
import {
  proficiencies,
  Proficiencies,
  ProficiencySources,
  proficiencySources,
} from '../../../rules/proficiencies';
import { schoolAccess, SpellLearner, spellLevelProblem } from '../../../rules/spell-learning';
import { LevelState, levelState } from '../../../rules/levels';
import { proficiencyBonus } from '../../../rules/proficiency';
import { raceModifiers } from '../../../rules/race-modifiers';
import {
  countedDamage,
  effectiveAttributes,
  fortifiedMax,
  fortifyBonus,
  fortifyEffects,
  PoolName,
  Pools,
} from '../../../rules/resources';
import { hitDiceAvailable } from '../../../rules/rests';
import { ATTRIBUTE_ABBR, sumParts, withoutZeros } from '../../../rules/roll-parts';
import { SpellOvercharge, spellOvercharges } from '../../../rules/spell-overcharge';
import {
  castProblem,
  schoolAttribute,
  spellDamage,
  spellHitParts,
  spellSaveDCParts,
  usesSaveDC,
  spellHealing,
  SpellHealing,
} from '../../../rules/spell-rolls';

/** The rules data the sheet needs, loaded once from public/data/. */
export interface SheetData {
  races: Race[];
  classes: CharacterClass[];
  birthsigns: Birthsign[];
  skills: SkillsData;
  spells: SpellsData;
  weapons: WeaponsData;
  armor: ArmorData;
  rules: RulesData;
  /** classes.json's caster tracks: the highest spell level per class level. */
  casterTracks: CasterTracks;
  /** classes.json shouts (Tongue and Graybeard). */
  shouts: Shout[];
}

/** A school the character is proficient in, and the highest spell level learnable now. */
export interface MagicAccessView {
  school: SpellSchool;
  track: CasterTrackName;
  /** null while the track allows no level yet (e.g. a Minor track before level 3). */
  maxLevel: SpellLevel | null;
  source: string;
}

/** What the player changes while playing (saved on the character). */
export type SheetState = Pick<
  Character,
  | 'resources'
  | 'gold'
  | 'knownSpells'
  | 'attributeDamage'
  | 'effects'
  | 'conditions'
  | 'addedDefenses'
  | 'powerUses'
  | 'notes'
  | 'learnedIngredientEffects'
  | 'weaponPoisons'
  | 'activeFeatures'
  | 'tempHealth'
  | 'deathSaves'
>;

export const COLLAPSED_PROBLEM = "Collapsed: you can't act";

export interface AttributeView {
  id: AttributeId;
  name: string;
  abbr: string;
  /** The character's own score (race, birthsign, class), without damage or Fortify. */
  normal: number;
  damage: number;
  /** Every Fortify and Constant item together; can be negative. */
  fortify: number;
  /** The Constant items' share, one part per item. */
  items: RollPart[];
  /** The score used for everything: normal − damage + fortify, 0-30. */
  current: number;
  mod: number;
  check: RollPart[];
  save: RollPart[];
  saveProficient: boolean;
  /** Why this save fails without a roll (Paralyzed, Stunned, Unconscious), or null. */
  saveAutoFail: string | null;
  /** Feature reminders for this attribute's saves and checks. */
  saveNotes: string[];
  checkNotes: string[];
  /** What gives its saves and checks advantage or disadvantage (pre-selected, never forced). */
  saveModes: ModeSource[];
  checkModes: ModeSource[];
}

/** A passive score: Passive Perception or Bargaining (Basic Rules, Skills). */
export interface PassiveView {
  name: string;
  parts: RollPart[];
  total: number;
}

export interface ConditionView {
  id: ConditionId;
  name: string;
  text: string;
  /** 'player' when added by the player (removable); otherwise what causes it. */
  source: ConditionSource;
  /** What the player typed when adding it: where it comes from and how long it lasts. */
  from: string | null;
  duration: string | null;
}

export interface SkillView {
  skill: Skill;
  abbr: string;
  proficient: boolean;
  expertise: boolean;
  parts: RollPart[];
  bonus: number;
  /** Skill floors (Master Thief: a d20 below 10 counts as 10), with the feature. */
  floor: { value: number; label: string } | null;
  /** What gives the check advantage or disadvantage. */
  modes: ModeSource[];
}

export interface PoolView {
  current: number;
  max: number;
  /** The maximum without Fortify effects. */
  baseMax: number;
  /** Every Fortify and Constant item together; can be negative. */
  fortify: number;
  /** The Constant items' share, one part per item. */
  items: RollPart[];
}

/** How a `when` reads in a refusal: "Not in heavy armor", "Only while Battle Fury is on". */
const SPELL_LEVEL_RANK: Record<SpellLevel, number> = {
  Novice: 1,
  Apprentice: 2,
  Journeyman: 3,
  Expert: 4,
  Master: 5,
};

const WHEN_TEXT: Record<string, string> = {
  wearingArmor: 'while wearing armor',
  noArmor: 'without armor',
  heavyArmor: 'in heavy armor',
  noHeavyArmor: 'without heavy armor',
  notHeavyLoad: 'without a heavy load',
  shield: 'with a shield',
  dualWielding: 'while dual wielding',
  emptyOffHand: 'with an empty off hand',
  bladeDiscipline: 'with one blade and an empty off hand',
  conscious: 'while conscious',
  undeadSummon: 'while you control an undead summon',
};

/** Features that change repairing gear; each names the feature, or is null. */
export interface RepairView {
  /** Armor Training: a check of 9 or less still restores durability. */
  neverFails: string | null;
  /** Armor Training: repairing during a short rest spends no tool use. */
  freeOnShortRest: string | null;
  /** Stronghold Smith: repairing is a bonus action. */
  bonusAction: string | null;
  /** Stronghold Smith, while conscious: armor pieces stop at this durability. */
  armorFloor: { value: number; label: string } | null;
}

export interface AttackView {
  itemId: string;
  weapon: Weapon;
  /** An enchanted weapon's enchantment text (the player applies it). */
  enchantment: string | null;
  /** A Strikes enchantment: spent and rolled automatically with "Roll damage". */
  strike: Strike | null;
  /** The save its enchantment calls for: the item's own DC. */
  enchantmentDC: { value: number; text: string } | null;
  /** Bows shoot Arrows, crossbows Bolts (the player picks which); null otherwise. */
  ammoKind: 'Arrow' | 'Bolt' | null;
  /** Melee weapons can be coated with a poison. */
  coatable: boolean;
  /** The poison on it, spent on the next hit. */
  poison: WeaponPoison | null;
  /** A Versatile weapon: in two hands now, and why it can't be; null for the others. */
  versatile: { on: boolean; die: string; problem: string | null } | null;
  /** null for thrown weapons, artifacts and unarmed strikes. */
  durability: Durability | null;
  /** A bound weapon: its effect's id (to end the spell) and name. */
  bound: { id: string; name: string } | null;
  hitParts: RollPart[];
  hitBonus: number;
  /** What gives the hit roll advantage or disadvantage. */
  modes: ModeSource[];
  damage: DamageFormula;
  /** Extra damage dice from features (Berserk +1d6), rolled with the weapon. */
  extraDamage: { label: string; formula: DamageFormula }[];
  damageText: string;
  /** Corkbulb ammunition: this much damage in all, nothing adds to it (logic/ammo.ts). */
  fixedDamage?: true;
  critMin: number;
  /** Brutal Critical: a critical hit rolls one extra weapon die (the feature's name). */
  critExtraDie: string | null;
  /** The off-hand weapon when dual wielding: a bonus action, no attribute mod to damage. */
  offHand: boolean;
  /** Power attack: one more weapon damage die, for fatigue (Basic Rules, Fatigue Costs). */
  powerAttack: ExertionView;
  /** Extra damage the player can add when the damage is rolled (Charged Steel, Feint...). */
  damageOptions: DamageOptionView[];
  /** Saves a hit or power attack with it can call for (Disarming Strike, Pounce, Death Strike...). */
  dcs: FeatureDCView[];
}

/** Damage a target takes after the hit (Rending Claws' bleeding), never part of the hit's damage. */
export interface LaterDamageView {
  featureKey: string;
  name: string;
  label: string;
  /** One button per number of bleeds: "1d6", "2d6", "3d6". */
  rolls: { label: string; dice: string }[];
}

/** An exertion with its fatigue cost (after features) and why it can't be taken now. */
export interface ExertionView {
  id: ExertionId;
  label: string;
  cost: number;
  costParts: RollPart[];
  problem: string | null;
}

/** A damage option of an attack: "+1d8 Charged Steel (2 left)". */
export interface DamageOptionView {
  key: string;
  featureKey: string;
  label: string;
  dice: string;
  formula: DamageFormula;
  /** "2 of 3 left", "5 magicka". */
  note: string | null;
  /** Absorbing Blade: rolling it restores this much magicka (one per die). */
  restoresMagicka: number;
  /** The save it calls for: "Endurance save (Stunning Strike)", DC 13 (options without dice). */
  dc: FeatureDCView | null;
  /** What it also does for free (Clawmaster: a stunned creature bleeds too). */
  also: { name: string; label: string; dc: FeatureDCView | null } | null;
  spendsUse: boolean;
  cost: FeatureCost;
  endsToggle: boolean;
  problem: string | null;
}

export interface SpellDamageView {
  damage: SpellDamage;
  formula: DamageFormula;
  text: string;
}

export interface SpellView {
  spell: Spell;
  known: KnownSpell;
  proficient: boolean;
  hitParts: RollPart[] | null;
  hitBonus: number | null;
  saveDC: number | null;
  saveDCParts: RollPart[] | null;
  damage: SpellDamageView[];
  /** Magicka the Cast button spends (0 for the Spell Mastery Apprentice spell). */
  cost: number;
  /** The cost's breakdown: "Magicka 5", "Efficient Casting -1"... */
  costParts: RollPart[];
  /** Natural roll that is a critical on the spell attack (Spell Critical: 19). */
  critMin: number;
  /** Healing roll (Healer's Oath: + Wil mod; Saint's Hands: dice at their maximum). */
  healing: (SpellHealing & { maxDice: boolean; text: string }) | null;
  /** Wizard Overcharge: the extra magicka (half the cost, round up); null when it can't be. */
  overcharge: { extraCost: number } | null;
  /** What overcharging this spell can do; more than one: the player picks (rules/spell-overcharge.ts). */
  overchargeKinds: SpellOvercharge[];
  /** Battle Magus: after a melee weapon hit it lands without a hit roll (the feature's name). */
  autoHit: string | null;
  /** Nightblade Spell Strike: Sneak Attack on a touch spell's hit, or null. */
  sneakAttack: { label: string; formula: DamageFormula } | null;
  /** How many times as long it lasts (Binder: 2). */
  durationTimes: number;
  /** Feature reminders for this spell (bonus action, summons...). */
  notes: string[];
  /**
   * Wizard Spell Mastery: 'free' (the Apprentice spell, never costs magicka) or 'shortRest'
   * (the Journeyman spell: free once per short rest, in `freeCasts`).
   */
  mastery: 'free' | 'shortRest' | null;
  /** The limited free casts that work on this spell (Spell Mastery, Curing Touch, Grand Working...). */
  freeCasts: FreeCastView[];
  /** Above what the character can learn at this level ("Too high for your level"). */
  tooHigh: string | null;
  /** Why Cast is disabled; null when it can be cast. */
  castProblem: string | null;
}

/** A cast without magicka, a limited number of times per rest. */
export interface FreeCastView {
  /** The key of its uses in powerUses. */
  key: string;
  /** "Grand Working". */
  name: string;
  /** Also overcharged for free (Grand Working). */
  overcharged: boolean;
  uses: { max: number; used: number; reset: FeatureReset };
  /** Why it can't be used now; magicka never matters. */
  problem: string | null;
}

/** powerUses key of Spell Mastery's free Journeyman cast (reset by short and long rests). */
export const SPELL_MASTERY_KEY = 'feature:spell-mastery';

/** A shout the character knows (Tongue, Graybeard). */
export interface ShoutView {
  shout: Shout;
  /** Storm Call, Call of Valor. */
  oncePerLongRest: boolean;
  /** A once-per-long-rest shout already used. */
  used: boolean;
  /** Voice DC: 8 + Prof + End mod (null when the shout has no save). */
  dc: FeatureDCView | null;
  /** What it does with 1, 2 or 3 words, up to the words the character can speak. */
  options: {
    words: 1 | 2 | 3;
    text: string;
    /** Its damage dice, with Dragon Aspect's. */
    dice: string | null;
    /** "+2d6 (Dragon Aspect)", already in `dice`. */
    bonus: string | null;
    /** The Voice afterwards (3 = locked until a short rest). */
    voice: VoiceState;
  }[];
  /** Why it can't be shouted now. */
  problem: string | null;
}

/** A DC a feature shows: "Personality save DC 13". */
export interface FeatureDCView {
  label: string;
  value: number;
  parts: RollPart[];
}

/**
 * One feature on the Features tab (and the Powers panel): its text, kind, uses, costs, and
 * whether it can be used now. Race traits, birthsign features, class, specialty and tale
 * features all come here (rules/features.ts).
 */
export interface FeatureView {
  key: string;
  id: string;
  source: string;
  origin: ActiveFeature['origin'];
  name: string;
  text: string;
  level?: number;
  /** The picks made for it ("Destruction"; "Lore, Sneak"), if any. */
  picks?: string[];
  kind: FeatureKind;
  /** The sheet carries out everything it does (otherwise: a counter and its text). */
  automated: boolean;
  uses: { max: number; used: number; left: number; reset: FeatureReset } | null;
  action: FeatureAction | null;
  cost: FeatureCost;
  /** Toggles: on now, with the option picked when turned on. */
  on: boolean;
  choice: string | null;
  /** Toggles that ask for a pick when turned on (Seven Graces). */
  choiceKind: 'attribute' | null;
  /** Fortify Health / Fatigue of a toggle: raised with the maximum when it is turned on. */
  fortifies: { target: 'health' | 'fatigue'; amount: number }[];
  duration: string | null;
  trigger: string | null;
  reason: string | null;
  /** What happens when it is used, with dice resolved for the level. */
  results: FeatureResult[];
  onEnd: FeatureResult[];
  dcs: FeatureDCView[];
  /** What it does to a target after the hit (Rending Claws). */
  laterDamage: LaterDamageView[];
  /** Roll buttons while a toggle is on (North Wind). */
  rollButtons: { label: string; dice: string }[];
  /** Known spells a free cast can be used on (Curing Touch, Saint's Path, Grand Working). */
  freeCastSpells: { id: string; name: string }[];
  /** Dragon Aspect: turning it on frees a recovering Voice at the start of the next turn. */
  freesVoice: boolean;
  /** Roll results it is offered on (Indomitable: saves). */
  followUp: ('attack' | 'save' | 'check')[];
  /** Why Use / Turn on is refused now; null when it can be used. */
  problem: string | null;
}

/** An active bound weapon, armor or shield. */
export interface BoundView {
  /** The effect's id, to end the spell. */
  id: string;
  name: string;
  source: string;
  duration: string | null;
  /** "1d8 + 4 · one-handed · +1 to hit · not a normal weapon". */
  detail: string;
  /** Names of the real items it set aside; they come back when it ends. */
  replaced: string[];
}

export interface SheetView {
  race: Race;
  cls: CharacterClass;
  birthsign: Birthsign;
  subclass: Subclass | null;
  /** A specialty this race can't choose, picked before the app checked it; it keeps working. */
  subclassNotice: string | null;
  /** Everything the level history adds up to (rules/levels.ts). */
  levels: LevelState;
  /**
   * What each level adds to max health (index 0 = level 1), with the Endurance mod the
   * character had at that level.
   */
  healthByLevel: number[];
  /**
   * What each level adds to base magicka, before percentages (index 0 = level 1): level 1
   * Int + Int mod, later levels half Int + Int mod, with the Int of that level. Without the
   * per-level class bonus (Arcane Devotion: `levels.magickaPerLevel` × level).
   */
  magickaByLevel: number[];
  shouts: ShoutView[];
  /** What the character's summons and companions get from it (rules/creatures.ts). */
  creatureOwner: CreatureOwner;
  /** Active bound spells: what each puts on the character and what it replaced. */
  bound: BoundView[];
  /** Equipped items not in use because of one: document id -> the spell's name. */
  setAside: Record<string, string>;
  /** Constant items in use: what the sheet applies and what the player does. */
  wornEnchantments: WornEnchantment[];
  /** The feature modifiers that apply now (rules/features.ts). */
  applied: AppliedModifier[];
  /**
   * Immunities, resistances and weaknesses: race, birthsign, features, worn items and the
   * ones the player added.
   */
  defenses: Defense[];
  /** Every damage type something applies to, with the net result and its sources. */
  netDefenses: { type: DamageType; net: NetDefense }[];
  /** The Lord's Trollkin: fire damage taken + this (half the level), or null. */
  trollkin: Trollkin | null;
  /** Conditions a feature keeps off (Unstoppable while furious...): id -> feature name. */
  conditionImmune: Partial<Record<ConditionId, string>>;
  /** Diseases caught and not cured yet (rules/diseases.ts). */
  diseases: DiseaseView[];
  /** Feature reminders by where they show. */
  featureNotes: {
    initiative: string[];
    ac: string[];
    damage: string[];
    attack: string[];
    item: string[];
    check: string[];
    shout: string[];
  };
  /** Trader's Eye: Armory and Spellbook purchases cost less. */
  priceDiscount: PriceDiscount | null;
  /** The shouting Voice (rules/shouts.ts): ready, or recovering after a shout. */
  voice: { state: VoiceState; text: string };
  /** Master of the Way with its use left: a three-word shout may leave the Voice ready. */
  voiceKeeper: { key: string; name: string } | null;
  /** Attacks per Attack action (Extra Attack). */
  attacksPerAction: number;
  /** Sprint, Leap, and with a shield Block and Shield bash (Basic Rules, Fatigue Costs). */
  exertions: ExertionView[];
  /**
   * With a shield: the Block roll (the Block skill check: Agility, Prof, racial Block bonus,
   * fatigue), the shield bash hit roll (Str + Prof in Block + fatigue) and its damage.
   */
  block: {
    parts: RollPart[];
    modes: ModeSource[];
    bashHit: RollPart[];
    bashModes: ModeSource[];
    bash: DamageFormula | null;
  } | null;
  /** Heavy armor costs 1 fatigue per round you move or attack; null when it doesn't apply. */
  heavyArmorFatigue: { cost: number; source: string } | null;
  /** Uncanny Dodge: a reaction that halves an attack's damage (the feature's name), or null. */
  halveDamage: string | null;
  /** Potent Draughts: potions you drink restore this much more (the proficiency bonus). */
  potionBonus: { value: number; label: string } | null;
  tempHealth: number;
  sexLabel: string;
  level: number;
  proficiencyBonus: number;
  movement: number;
  modifiers: Modifier[];
  attributes: AttributeView[];
  mods: Record<AttributeId, number>;
  pools: Record<PoolName, PoolView>;
  fatigueBand: FatigueBandName;
  fatigueMod: number | null;
  /** What "Regain" gives at the end of a turn. */
  fatigueRecovery: FatigueRecovery;
  encumbrance: CarryLoad & {
    /** The weight really carried, without Burden. */
    weight: number;
    /** What the tier does (Basic Rules). */
    effects: string;
  };
  ac: {
    total: number;
    parts: RollPart[];
    /** Each worn piece (pairs listed per piece), its armor points, the total and the bonus. */
    pieces: { name: string; points: number; durability: Durability | null }[];
    shield: { name: string; ac: number; durability: Durability | null } | null;
    armorPoints: number;
    armorBonus: number;
  };
  repair: RepairView;
  /** Alchemy: proficiency, how many effects of each ingredient training shows, the check. */
  alchemy: { proficient: boolean; knownCount: number; checkParts: RollPart[] };
  initiative: { parts: RollPart[]; bonus: number; modes: ModeSource[] };
  skills: SkillView[];
  passives: PassiveView[];
  /** What the character is proficient in (class, subclass from level 3, racial Block). */
  proficiencies: Proficiencies;
  /** The same, with where each one comes from (the Proficiencies block). */
  proficiencySources: ProficiencySources;
  /** Proficient schools with their caster track; any other school is Novice only. */
  magicAccess: MagicAccessView[];
  attacks: AttackView[];
  laterDamage: LaterDamageView[];
  spells: SpellView[];
  features: FeatureView[];
  hitDice: { die: string; available: number; total: number };
  /**
   * Why attacks, casting, checks, powers and items can't be used (Collapsed, Stunned,
   * Paralyzed, Unconscious); null when they can.
   */
  actProblem: string | null;
  conditions: ConditionView[];
  /** Every condition of the rules (Basic Rules p. 11), for adding one. */
  conditionRules: ConditionRule[];
  /** What gives every attack roll (also spells and items) advantage or disadvantage. */
  attackModes: ModeSource[];
  /** Reminders shown with checks. */
  checkNotes: string[];
}

/** The current pools: saved values, or the maximums when `resources` is null (full). */
export function currentPools(resources: CurrentResources | null, max: Pools): Pools {
  if (!resources) return { ...max };
  return {
    health: Math.min(resources.health, max.health),
    magicka: Math.min(resources.magicka, max.magicka),
    fatigue: Math.min(resources.fatigue, max.fatigue),
  };
}

/** The catalog of the plain weapons and armor (without items.json). */
export function baseCatalog(data: SheetData): CatalogIndex {
  return indexCatalog(buildCatalog(data.weapons, data.armor, null));
}

/** The immunities, resistances and weaknesses among a race's or birthsign's modifiers. */
function modifierDefenses(modifiers: readonly Modifier[], source: string): Defense[] {
  return modifiers.flatMap((m) =>
    m.type === 'immunity' || m.type === 'resistance' || m.type === 'weakness'
      ? [{ defense: m.type, to: m.to, source }]
      : [],
  );
}

/** What a bound spell gives, in short. */
function boundDetail(
  id: BoundId,
  equipped: readonly GearInUse[],
  effectId: string,
  armorType: ArmorType,
): string {
  const mine = equipped.filter((e) => e.bound?.id === effectId).map((e) => e.entry);
  const { kind, ac } = BOUND[id];
  if (kind === 'weapon') {
    const hands = mine[0]?.weapon?.hands === 2 ? 'two-handed' : 'one-handed';
    return `${mine[0]?.keyStat} · ${hands} · +1 to hit · not a normal weapon`;
  }
  if (kind === 'shield') return `Shield +${mine[0]?.shield?.ac} AC · +${ac} AC`;
  const points = mine.reduce((n, e) => n + (e.armor?.armorPoints ?? 0) * (e.armor?.pieces ?? 1), 0);
  return [
    `${points} armor points`,
    ...(ac ? [`+${ac} AC`] : []),
    `counts as ${armorType} armor`,
  ].join(' · ');
}

const SNEAK_ATTACK = 'sneak-attack';

/**
 * Writ of Execution: while it is on, Sneak Attack also comes as "vs your mark", +N per die
 * (`sneakAttackPerDie`), so the player picks the right one.
 */
function withWrit(
  sources: DamageOptionSource[],
  applied: readonly AppliedModifier[],
): DamageOptionSource[] {
  const writ = ofType(applied, 'sneakAttackPerDie')[0];
  if (!writ) return sources;
  return sources.flatMap((o) =>
    o.feature.id === SNEAK_ATTACK
      ? [
          o,
          {
            ...o,
            key: `${o.key}+mark`,
            label: `Sneak Attack vs your mark (${writ.feature.name}, +${writ.modifier.value} per die)`,
            perDie: { value: writ.modifier.value, label: writ.feature.name },
          },
        ]
      : [o],
  );
}

/**
 * Works out the whole sheet. Throws if the character refers to rules data that is missing.
 * Items resolve through `catalog` (by default the plain weapons and armor only).
 */
export function deriveSheet(
  character: Character,
  state: SheetState,
  items: readonly WithId<InventoryItem>[],
  data: SheetData,
  catalog: CatalogIndex = baseCatalog(data),
): SheetView {
  const race = data.races.find((r) => r.id === character.raceId);
  const cls = data.classes.find((c) => c.id === character.classId);
  const birthsign = data.birthsigns.find((b) => b.id === character.birthsignId);
  if (!race || !cls || !birthsign) throw new Error('The character refers to unknown rules data');
  const level = character.level;
  const levels = levelState(cls, character.levelHistory, level);
  const subclass = levels.subclass;
  const toggles = state.activeFeatures ?? {};

  const fightingStyle: FightingStyle | undefined =
    cls.levelOneChoice?.kind === 'fightingStyle'
      ? cls.levelOneChoice.options.find((s) => s.name === character.fightingStyle)
      : undefined;
  const features = activeFeatures({ levels, race, birthsign, fightingStyle });
  // First pass, before equipment and pools are known: modifiers without conditions
  // (Fortify from toggles such as Adrenaline Rush, save and expertise grants).
  const early = appliedModifiers(features, toggles, null);

  const modifiers = [...raceModifiers(race, character.sex), ...birthsign.modifiers];
  const base = Object.fromEntries(
    Object.entries(character.baseAttributes).map(([id, roll]) => [id, roll.value]),
  ) as Record<AttributeId, number>;
  const normal = finalAttributes(
    base,
    modifiers,
    cls.favoredAttributes,
    levels.improvements,
    level,
  );

  const prof = proficiencyBonus(level);
  const profInput = {
    cls,
    subclass,
    level,
    chosenSkills: character.chosenSkillProficiencies,
    expertiseSkills: character.expertiseSkillIds,
    modifiers,
    raceName: race.name,
    beast: race.beast ?? false,
    tales: levels.tales,
    featureExpertise: [
      ...levels.featureExpertise,
      ...ofType(early, 'expertise').map((a) => ({
        value: a.modifier.skill,
        source: `${a.feature.name} (${a.feature.source})`,
      })),
    ],
    featureSaves: ofType(early, 'saveProficiency').map((a) => ({
      value: a.modifier.attribute,
      source: `${a.feature.name} (${a.feature.source})`,
    })),
  };
  const profs = proficiencies(profInput);

  // What is in use comes before the numbers, because Constant items change attributes and
  // maximums. Gear the character can't use (class proficiencies) is ignored, even if equipped;
  // so is what a bound item replaces. Bound items count (rules/bound.ts).
  const gear = effectiveEquipment(items, state.effects, catalog, profs);
  const equipped: GearInUse[] = gear.inUse;
  const constant = wornItems(equipped);
  const ownEffects: PlayEffect[] = [...state.effects, ...featureFortifyEffects(early)];
  // Diseases stop at 1 and 30 with the items counted; "becomes 30" items count the diseases.
  const damaged = countedDamage(state.attributeDamage, normal);
  const diseases = diseasePlayEffects(state.effects, normal, damaged, [
    ...ownEffects,
    ...itemPlayEffects(constant, normal, damaged, ownEffects),
  ]);
  const withDiseases = [...ownEffects, ...diseases];
  const allEffects: PlayEffect[] = [
    ...withDiseases,
    ...itemPlayEffects(constant, normal, damaged, withDiseases),
  ];
  const itemParts = (target: FortifyTarget): RollPart[] =>
    fortifyEffects(allEffects)
      .filter((e) => (isItemEffect(e) || isDiseaseChange(e)) && e.target === target)
      .map((e) => ({ label: e.source, value: e.amount }));
  const current = effectiveAttributes(normal, damaged, allEffects);
  const mods = Object.fromEntries(
    (Object.keys(current) as AttributeId[]).map((a) => [a, attributeModifier(current[a])]),
  ) as Record<AttributeId, number>;

  const profSources = proficiencySources(profInput);
  const levelNames = data.spells.levels;
  const learner: SpellLearner = {
    cls,
    subclass,
    level,
    knownSpellIds: [],
    learnedSchools: levels.learnedSchools,
    tales: levels.tales,
    casterTracks: data.casterTracks,
  };
  const accessSource = (school: SpellSchool, via: string): string => {
    if (via === 'subclass' && subclass) return `${subclass.name} (subclass)`;
    if (via === 'tale') {
      const tale = levels.tales.find((t) => t.grants?.schools?.includes(school));
      return tale ? `${tale.name} (tale)` : 'Tale';
    }
    if (via === 'learned') return `Learned (${cls.name}), no proficiency bonus`;
    return `${cls.name} (class)`;
  };
  const magicAccess: MagicAccessView[] = [...schoolAccess(learner).entries()].map(
    ([school, access]) => ({
      school,
      track: access.track,
      maxLevel: access.maxRank > 0 ? (levelNames[access.maxRank - 1] ?? null) : null,
      source: accessSource(school, access.via),
    }),
  );

  // Pools: base maximums from the rules, then Fortify effects on top. Every level adds to
  // health and magicka with the score of that level (an ASI counts from the level it's
  // taken, never before). Current damage, Drain and Fortify on an attribute recalculate the
  // derived pools (Spellbook, Damage/Drain Attribute), so they shift every level's score by
  // the same amount (attributeDamage and Fortify, as in effectiveAttribute).
  const byLevelScores = attributesByLevel(
    base,
    modifiers,
    cls.favoredAttributes,
    levels.improvements,
    level,
  ).map((scores) => effectiveAttributes(scores, damaged, allEffects));
  const healthLevels = healthByLevel(
    cls.hitDie,
    byLevelScores.map((s) => attributeModifier(s.endurance)),
    attributeModifier(byLevelScores[0].strength),
    levels.healthRolls,
  );
  const magickaLevels = magickaByLevel(byLevelScores.map((s) => s.intelligence));
  const baseMax: Pools = {
    health: healthLevels.reduce((a, b) => a + b, 0),
    magicka: maxMagicka(
      magickaLevels.reduce((a, b) => a + b, 0) + levels.magickaPerLevel * level,
      modifiers,
    ),
    fatigue: maxFatigue(mods.strength, mods.endurance, mods.agility, mods.willpower),
  };
  // An item can lower a maximum (Fork of Horripilation): magicka to 0, the others to 1.
  const max: Pools = {
    health: Math.max(1, fortifiedMax(baseMax.health, allEffects, 'health')),
    magicka: Math.max(0, fortifiedMax(baseMax.magicka, allEffects, 'magicka')),
    fatigue: Math.max(1, fortifiedMax(baseMax.fatigue, allEffects, 'fatigue')),
  };
  const now = currentPools(state.resources, max);
  const pool = (p: PoolName): PoolView => ({
    current: now[p],
    max: max[p],
    baseMax: baseMax[p],
    fortify: fortifyBonus(allEffects, p),
    items: itemParts(p),
  });

  const band = fatigueBand(now.fatigue, max.fatigue);
  const fatigueMod = fatigueBandModifier(band);

  const unblinded = activeConditions(state.conditions, now).map((c) => c.id);
  const conditionRules = data.rules.conditions;
  const cantAct = actProblem(unblinded, conditionRules);
  const silenced = castBlock(unblinded, conditionRules);

  // Feather and Burden count before the tier, so AC, Agility rolls and movement follow.
  const weight = carriedWeight(items, catalog);
  const carry = carryLoad(weight, current.strength, allEffects);
  const { tier } = carry;

  const constantModifiers = itemModifiers(constant);
  const shield = equipped.find((e) => e.entry.shield)?.entry ?? null;
  const heldWeapons = equipped.filter(
    (e) => e.entry.weapon && e.entry.category !== 'ammunition',
  );
  const emptyOffHand =
    heldWeapons.length === 1 && heldWeapons[0].entry.weapon!.hands === 1 && !shield;
  const blade = heldWeapons[0]?.entry.weapon;
  const conditionsFor = (worn: WornArmorPiece[]): FeatureConditions => ({
    wearingArmor: worn.length > 0,
    heavyArmor: worn.length > 0 && paysHeavyArmorFatigue(worn),
    notHeavyLoad: tier !== 'Heavy' && tier !== 'Overloaded',
    shield: !!shield,
    dualWielding: canDualWield(
      heldWeapons.map((e) => e.entry.weapon!),
      features.some((f) => (f.effect.modifiers ?? []).some((m) => m.type === 'dualWieldAny')),
    ),
    emptyOffHand,
    bladeDiscipline:
      emptyOffHand &&
      !!blade &&
      (blade.skill === 'Long Blade' || blade.skill === 'Short Blade'),
    conscious: !unblinded.includes('unconscious'),
    undeadSummon: controlsUndead(state.effects),
  });
  // Heavy armor still on after its proficiency is lost (levelled down) counts for nothing else.
  const heavyOn = paysHeavyArmorFatigue(
    wornPieces(
      items.filter((i) => !gear.setAside[i.id]),
      catalog,
    ),
  );
  const wearing = (boundAs: ArmorType) => {
    const worn = equipped.flatMap((e) =>
      piecesOf([e]).map((p) => (e.bound ? { ...p, type: boundAs } : p)),
    );
    const conditions = conditionsFor(worn);
    const applied = [...appliedModifiers(features, toggles, conditions), ...constantModifiers];
    const acParts = armorClassParts({
      pieces: worn,
      attributeMods: mods,
      shieldAc: shield?.shield?.ac ?? 0,
      modifiers,
      encumbrance: tier,
      unarmoredDefense: cls.unarmoredDefense,
      fightingStyle,
      effects: fortifyBonus(allEffects, 'armorClass'),
      extra: [...gear.ac, ...bonusParts(applied, 'ac')],
    });
    return { boundAs, worn, conditions, applied, acParts, total: sumParts(acParts) };
  };
  // Bound armor counts as any armor type: the one with the best AC, the lightest of equals.
  const boundArmor = equipped.some((e) => e.bound && e.entry.armor);
  const best = (boundArmor ? ARMOR_TYPES : ARMOR_TYPES.slice(0, 1))
    .map(wearing)
    .reduce((a, b) => (b.total > a.total ? b : a));
  const { worn, conditions, applied, acParts } = best;
  const wornPoints = totalArmorPoints(worn);

  // Defenses: race, birthsign, features, worn items, then what the player added.
  const defenses: Defense[] = [
    ...modifierDefenses(raceModifiers(race, character.sex), race.name),
    ...modifierDefenses(birthsign.modifiers, birthsign.name),
    ...featureDefenses(applied),
    ...equipped.flatMap(({ entry }) =>
      (entry.enchantment?.defenses ?? []).map((d) => ({ ...d, source: entry.name })),
    ),
    ...state.addedDefenses.map(
      (d): Defense => ({
        defense: d.defense,
        to: d.type,
        source: d.source ?? 'added by you',
        resistEffect: d.resistEffect,
      }),
    ),
  ];
  // Boots of Blinding Speed: Blinded, unless magic resistance cancels it.
  const blinding = constant.find((w) => w.enchantment.effects.some((e) => e.type === 'blinded'));
  const unblindedBy = blinding ? blindnessCancelledBy(applied, defenses) : null;
  const active = activeConditions(
    state.conditions,
    now,
    blinding && !unblindedBy ? blinding.name : null,
  );
  const conditionIds = active.map((c) => c.id);

  const ctx: RollContext = {
    mods,
    proficiencyBonus: prof,
    fatigueMod,
    encumbrance: tier,
    modifiers,
  };

  // Advantage and disadvantage: conditions first, then features.
  const checkModes = (attribute: AttributeId, skill?: string): ModeSource[] => [
    ...conditionCheckModes(conditionIds),
    ...diseaseCheckModes(state.effects, attribute),
    ...featureModes(applied, 'check', { attribute, skill }),
  ];
  const attackModes = (weapon?: Weapon): ModeSource[] => [
    ...conditionAttackModes(conditionIds),
    ...featureModes(applied, 'attack', { weapon }),
  ];

  const saveBonus = bonusParts(applied, 'save');
  const attributes = data.skills.attributes.map((info): AttributeView => {
    const saveProficient = profs.saves.includes(info.id);
    return {
      id: info.id,
      name: info.name,
      abbr: info.abbr,
      normal: normal[info.id],
      damage: damaged[info.id] ?? 0,
      fortify: fortifyBonus(allEffects, info.id),
      items: itemParts(info.id),
      current: current[info.id],
      mod: mods[info.id],
      check: attributeCheckParts(info.id, ctx, checkBonuses(applied, info.id)),
      save: savingThrowParts(info.id, ctx, saveProficient, saveBonus),
      saveProficient,
      saveAutoFail: saveAutoFail(conditionIds, info.id, conditionRules),
      saveNotes: notesFor(applied, 'save', { attribute: info.id }),
      checkNotes: notesFor(applied, 'check', { attribute: info.id }),
      saveModes: featureModes(applied, 'save', { attribute: info.id }),
      checkModes: checkModes(info.id),
    };
  });

  const jack = ofType(applied, 'jackOfAllTrades')[0];
  const floors = ofType(applied, 'skillFloor');
  const trainingOf = (skill: Skill) => {
    const expertise = profs.expertise.has(skill.id);
    return { proficient: expertise || profs.skills.has(skill.id), expertise };
  };
  const skillExtra = (skill: Skill, proficient: boolean): RollPart[] => [
    ...(jack && !proficient
      ? [{ label: jack.feature.name, value: Math.floor(prof / 2) }]
      : []),
    ...checkBonuses(applied, bestAttribute(skill.attributes, mods)),
    ...skillBonuses(applied, skill.id),
  ];
  const skills = data.skills.skills.map((skill): SkillView => {
    const training = trainingOf(skill);
    const parts = skillCheckParts(skill, ctx, training, skillExtra(skill, training.proficient));
    const floor = floors
      .filter((f) =>
        f.modifier.skills === 'proficient'
          ? training.proficient
          : f.modifier.skills.includes(skill.id),
      )
      .reduce<{ value: number; label: string } | null>(
        (best, f) =>
          best && best.value >= f.modifier.value
            ? best
            : { value: f.modifier.value, label: f.feature.name },
        null,
      );
    return {
      skill,
      abbr: parts[0].label,
      ...training,
      parts,
      bonus: sumParts(parts),
      floor,
      modes: checkModes(bestAttribute(skill.attributes, mods), skill.id),
    };
  });

  const alchemySkill = skills.find((s) => s.skill.id === 'alchemy');

  const passives = (
    [
      ['Passive Perception', 'perception'],
      ['Bargaining', 'mercantile'],
    ] as const
  ).flatMap(([name, id]): PassiveView[] => {
    const skill = data.skills.skills.find((s) => s.id === id);
    if (!skill) return [];
    const training = trainingOf(skill);
    // Jack of All Trades counts here too (decided with the player); check bonuses don't
    // (nothing is rolled).
    const extra =
      jack && !training.proficient ? [{ label: jack.feature.name, value: Math.floor(prof / 2) }] : [];
    const parts = passiveParts(skill, ctx, training, extra);
    return [{ name, parts, total: sumParts(parts) }];
  });

  const warwyrd =
    birthsign.modifiers.some((m) => m.type === 'meleeHitBonus') && character.birthsignRoll
      ? character.birthsignRoll.value
      : null;
  const attackCtx: AttackContext = {
    ...ctx,
    weaponProficiencies: profs.weapons,
    warwyrd,
  };
  const usesCtx: UsesContext = { level, proficiencyBonus: prof, mods };
  const exertion = (id: ExertionId, base: number): ExertionView => {
    const { cost, parts } = exertionCost(id, base, applied, tier);
    return {
      id,
      label: EXERTION_LABEL[id],
      cost,
      costParts: parts,
      problem: cantAct ?? exertionProblem(id, cost, now.fatigue, band, tier),
    };
  };
  // DCs: 8 + Prof + an attribute mod, or a school's Spell Save DC.
  const schoolDC = (school: SpellSchool): RollPart[] => {
    const attribute = schoolAttribute({ school } as Spell, data.spells.schools);
    return spellSaveDCParts(attribute, mods[attribute], prof, profs.schools.includes(school), {
      expertise: profs.expertise.has(school.toLowerCase()),
      focus: levels.schoolFocus[school] ?? 0,
      dcExtra: saveDCBonuses(applied, school),
    });
  };
  /** `weapon`: the one attacking, for a DC that follows it (else the first one held). */
  const dcOf = (dc: FeatureDC, weapon: Weapon | null | undefined = blade): FeatureDCView => {
    let parts: RollPart[];
    if (dc.school) parts = schoolDC(dc.school);
    else {
      // 'weapon': the attribute the held weapon uses (Disarming Strike).
      const attribute: AttributeId =
        dc.attribute === 'weapon' || !dc.attribute
          ? weapon
            ? damageAttribute(weapon)
            : 'strength'
          : dc.attribute;
      parts = [
        { label: 'Base', value: 8 },
        { label: 'Prof', value: prof },
        { label: ATTRIBUTE_ABBR[attribute], value: mods[attribute] },
      ];
    }
    return { label: dc.label, value: sumParts(parts), parts };
  };

  const optionSources = withWrit(damageOptionSources(features, applied, level), applied);
  const optionView = (o: DamageOptionSource): DamageOptionView => {
    const limits = o.spendsUse ? featureUses(o.feature, applied, usesCtx) : null;
    const left = limits ? Math.max(0, limits.max - (state.powerUses[o.feature.key] ?? 0)) : null;
    const notes = [
      ...(limits ? [`${left} of ${limits.max} left`] : []),
      ...(o.cost.magicka ? [`${o.cost.magicka} magicka`] : []),
      ...(o.cost.fatigue ? [`${o.cost.fatigue} fatigue`] : []),
    ];
    const problem =
      left === 0
        ? `${o.feature.name} is used up until your next ${limits!.reset === 'short' ? 'short or long' : 'long'} rest`
        : o.cost.magicka && now.magicka < o.cost.magicka
          ? `Not enough magicka for ${o.feature.name} (needs ${o.cost.magicka}, you have ${now.magicka})`
          : o.cost.fatigue && now.fatigue < o.cost.fatigue
            ? `Not enough fatigue for ${o.feature.name} (needs ${o.cost.fatigue}, you have ${now.fatigue})`
            : null;
    // Options without dice add nothing to the roll; their effect shows with the result.
    const dice = o.dice ? parseDice(o.dice) : { count: 0, sides: 1, modifier: 0 };
    const absorbing = o.feature.id === SNEAK_ATTACK ? hasModifier(applied, 'absorbingBlade') : null;
    return {
      key: o.key,
      featureKey: o.feature.key,
      label: o.label,
      dice: o.dice,
      formula: {
        dice,
        parts: o.perDie ? [{ label: o.perDie.label, value: o.perDie.value * dice.count }] : [],
      },
      note: notes.length ? notes.join(', ') : null,
      restoresMagicka: absorbing ? dice.count : 0,
      dc: o.dc ? dcOf(o.dc) : null,
      also: o.also
        ? {
            name: o.also.name,
            label: o.also.label,
            dc: o.also.dc ? dcOf(o.also.dc) : null,
          }
        : null,
      spendsUse: o.spendsUse,
      cost: o.cost,
      endsToggle: o.endsToggle,
      problem,
    };
  };
  const dualWielding = conditions.dualWielding;
  const offHandMod = hasModifier(applied, 'offHandMod');
  // Enchanted weapons attack with their base weapon's stats (the catalog fills them in).
  const mainWeapons = equipped.filter(({ entry }) => entry.weapon);
  const handTaken = otherHandTaken(equipped);
  const attackRow = (
    itemId: string,
    weapon: Weapon,
    offHand: boolean,
    gear: Pick<
      AttackView,
      | 'enchantment'
      | 'enchantmentDC'
      | 'strike'
      | 'ammoKind'
      | 'coatable'
      | 'poison'
      | 'versatile'
      | 'durability'
      | 'bound'
    >,
    withOptions: boolean,
  ): AttackView => {
    const hitParts = weaponHitParts(weapon, attackCtx, [
      ...(gear.bound ? [BOUND_HIT] : []),
      ...ownHitParts(constant, itemId),
      ...weaponHitBonuses(applied, weapon),
    ]);
    const full = weaponDamage(weapon, mods, weaponDamageBonuses(applied, weapon, level));
    const attribute = ATTRIBUTE_ABBR[damageAttribute(weapon)];
    const keepMod = !offHand || !!offHandMod;
    const reroll = rerollLowFor(applied, weapon);
    const damage: DamageFormula = {
      ...full,
      parts: keepMod ? full.parts : full.parts.filter((p) => p.label !== attribute),
      ...(reroll ? { rerollLow: reroll } : {}),
    };
    const extraDamage = weaponDamageDice(applied, weapon).map((d) => ({
      label: d.label,
      formula: { dice: parseDice(d.dice), parts: [] },
    }));
    return {
        itemId,
        weapon,
        ...gear,
        hitParts,
        hitBonus: sumParts(hitParts),
        modes: attackModes(weapon),
        damage,
        extraDamage,
        damageText: [formatDamage(damage), ...extraDamage.map((d) => formatDamage(d.formula))].join(
          ' + ',
        ),
        critMin: Math.max(2, critMin(weapon) - weaponCritWidening(applied, weapon)),
        critExtraDie: full.dice.count ? critExtraDieFor(applied, weapon) : null,
        offHand,
        powerAttack:
          dualWielding && !isUnarmed(weapon)
            ? exertion('dualPowerAttack', EXERTION_BASE_COST.dualPowerAttack)
            : exertion('powerAttack', powerAttackCost(weapon)),
        damageOptions: withOptions
          ? optionSources.filter((o) => weaponMatches(weapon, o.weapons)).map(optionView)
          : [],
        dcs: withOptions
          ? ofType(applied, 'dc').flatMap(({ modifier: { dc } }) =>
              dc.onAttacks && weaponMatches(weapon, dc.onAttacks) ? [dcOf(dc, weapon)] : [],
            )
          : [],
      };
  };
  const weaponAttacks = mainWeapons.flatMap(({ item, entry, bound }): AttackView[] => {
    if (!entry.weapon) return [];
    // Versatile: the bigger die in two hands, otherwise the same one-handed weapon.
    const versatile = isVersatile(entry.weapon)
      ? {
          on: !handTaken && state.effects.some((e) => isTwoHands(e) && e.itemId === item.id),
          die: entry.weapon.versatileDie!,
          problem: handTaken,
        }
      : null;
    const weapon = versatile?.on ? inTwoHands(entry.weapon) : entry.weapon;
    // The second of two dual-wielded weapons is the off-hand attack (a bonus action).
    const offHand = dualWielding && heldWeapons[1]?.item.id === item.id;
    return [
      attackRow(
        item.id,
        weapon,
        offHand,
        {
          enchantment: entry.enchantment?.text ?? null,
          enchantmentDC: itemSaveDC(entry.enchantment, !!item.customEnchantment),
          strike: strikeOf(entry),
          ammoKind: ammoKind(weapon),
          // A bound weapon is gone with its spell: poison isn't put on it.
          coatable: !bound && canBeCoated(weapon, entry.category),
          bound: bound ? { id: bound.id, name: BOUND[bound.bound].name } : null,
          versatile,
          poison: state.weaponPoisons[item.id] ?? null,
          durability: durabilityOf(entry, item),
        },
        true,
      ),
    ];
  });
  // Unarmed strikes (anyone; Martial Arts sets the die) and racial ones (Bite, Claws), after
  // the weapons.
  const unarmedAttacks = unarmedStrikes(
    mods,
    unarmedDie(applied, level),
    ofType(applied, 'unarmedAttack').map((a) => a.modifier),
  ).map((weapon) =>
    attackRow(
      weapon.id,
      weapon,
      false,
      {
        enchantment: null,
        enchantmentDC: null,
        strike: null,
        ammoKind: null,
        coatable: false,
        poison: null,
        versatile: null,
        durability: null,
        bound: null,
      },
      true,
    ),
  );
  const attacks = [...weaponAttacks, ...unarmedAttacks];
  const laterDamage = optionSources.flatMap((o): LaterDamageView[] => {
    if (!o.later) return [];
    const { dice, label, stacks } = o.later;
    const one = parseDice(dice);
    return [
      {
        featureKey: o.feature.key,
        name: o.feature.name,
        label,
        rolls: Array.from({ length: stacks }, (_, i) => ({
          label: stacks > 1 ? `${label} (${i + 1} of ${stacks} at once)` : label,
          dice: `${one.count * (i + 1)}d${one.sides}`,
        })),
      },
    ];
  });
  // Rogue Parry: Block with a one-handed melee weapon, rolled with Speed.
  const parry = ofType(applied, 'blockWithWeapon')[0] ?? null;
  const parryWeapon =
    !shield && parry
      ? heldWeapons.find((e) => e.entry.weapon!.hands === 1 && e.entry.weapon!.skill !== 'Marksman')
      : undefined;
  const exertions: ExertionView[] = [
    exertion('sprint', EXERTION_BASE_COST.sprint),
    exertion('leap', EXERTION_BASE_COST.leap),
    ...(shield || parryWeapon
      ? [
          {
            ...exertion('block', EXERTION_BASE_COST.block),
            ...(shield ? {} : { label: 'Block (Parry)' }),
          },
        ]
      : []),
    ...(shield ? [exertion('shieldBash', EXERTION_BASE_COST.shieldBash)] : []),
  ];
  const blockSkill = skills.find((sk) => sk.skill.id === 'block');
  // With a shield: the Block skill roll; parrying with a weapon uses the feature's attribute
  // instead of Agility (Rogue Parry: Speed), so a heavy load's Agility penalty doesn't count.
  let blockParts: RollPart[] = blockSkill?.parts ?? [];
  if (blockSkill && !shield && parry) {
    const skill: Skill = { ...blockSkill.skill, attributes: [parry.modifier.attribute] };
    const training = trainingOf(skill);
    blockParts = skillCheckParts(skill, ctx, training, skillExtra(skill, training.proficient));
  }
  const heavyFree = hasModifier(applied, 'noHeavyArmorFatigue');
  const heavyArmorFatigue = conditions.heavyArmor
    ? heavyFree
      ? { cost: 0, source: heavyFree.feature.name }
      : { cost: 1, source: 'Heavy armor' }
    : null;
  const potent = hasModifier(applied, 'potionBonus');

  const sneakSource = hasModifier(applied, 'sneakAttackSpells')
    ? optionSources.find((o) => o.feature.id === SNEAK_ATTACK && !o.perDie)
    : undefined;
  const spellSneakAttack = sneakSource
    ? { label: sneakSource.label, formula: { dice: parseDice(sneakSource.dice), parts: [] } }
    : null;
  const noCasting = ofType(applied, 'noCasting')[0];
  const castingBlocked = noCasting ? `${noCasting.feature.name}: you can't cast spells` : null;
  const spellCritMin = 20 - spellCritWidening(applied);
  const devoted = levels.devotedSchools;
  /** A free cast on a spell: `blocked` is why the spell can't be cast at all. */
  const freeCastView = (
    key: string,
    name: string,
    limits: { max: number; reset: FeatureReset },
    blocked: string | null,
    overcharged: boolean,
  ): FreeCastView => {
    const used = state.powerUses[key] ?? 0;
    const spent =
      used >= limits.max
        ? `Used: free again after a ${limits.reset === 'short' ? 'short or long' : 'long'} rest`
        : null;
    return { key, name, overcharged, uses: { ...limits, used }, problem: blocked ?? spent };
  };
  const freeCastFeatures = features.flatMap((f) =>
    (f.effect.result ?? []).flatMap((r) => (r.type === 'freeCast' ? [{ feature: f, result: r }] : [])),
  );
  /** Bound weapons need the weapon's skill: said before any magicka is paid. */
  const boundWeaponProblem = (spell: Spell): string | null => {
    const id = boundOfSpell(spell);
    const entry = id && BOUND[id].kind === 'weapon' ? boundEntries(id, catalog)[0] : null;
    return entry ? usableProblem(entry, profs) : null;
  };
  const spells = state.knownSpells.flatMap((known): SpellView[] => {
    const spell = data.spells.spells.find((s) => s.id === known.spellId);
    if (!spell) return [];
    const attribute = schoolAttribute(spell, data.spells.schools);
    const proficient = profs.schools.includes(spell.school);
    const extras = {
      expertise: profs.expertise.has(spell.school.toLowerCase()),
      focus: levels.schoolFocus[spell.school] ?? 0,
      dcExtra: saveDCBonuses(applied, spell.school),
      hitExtra: bonusParts(applied, 'attackBonus'),
    };
    const hitParts = spell.attack ? spellHitParts(spell, attribute, ctx, proficient, extras) : null;
    const dcParts = usesSaveDC(spell)
      ? spellSaveDCParts(attribute, mods[attribute], prof, proficient, extras)
      : null;
    const tooHigh = spellLevelProblem(spell, learner);
    const mastered = levels.spellMastery.includes(spell.id) && !tooHigh;
    const mastery = mastered ? (spell.levelRank <= 2 ? 'free' : 'shortRest') : null;
    const costParts = spellCostParts(spell, applied, devoted);
    const cost = mastery === 'free' ? 0 : sumParts(costParts);
    const damageExtra = ofType(applied, 'spellDamage')
      .filter((a) => spellMatches(spell, a.modifier.spells, devoted))
      .map((a) => ({
        label: `${a.feature.name} (${ATTRIBUTE_ABBR[a.modifier.attribute]})`,
        value: mods[a.modifier.attribute],
      }));
    const healingBonus = ofType(applied, 'healingBonus').filter((a) =>
      spellMatches(spell, a.modifier.spells, devoted),
    );
    // Every healing spell has its roll; features only add to it.
    const heals = spellHealing(spell);
    let healing: SpellView['healing'] = null;
    if (heals) {
      const healingMax =
        !heals.temporary &&
        ofType(applied, 'healingMax').some((a) => spellMatches(spell, a.modifier.spells, devoted));
      const formula: DamageFormula = {
        ...heals.formula,
        parts: healingBonus.map((a) => ({
          label: `${a.feature.name} (${ATTRIBUTE_ABBR[a.modifier.attribute]})`,
          value: mods[a.modifier.attribute],
        })),
      };
      healing = {
        ...heals,
        formula,
        maxDice: healingMax,
        text: `${formatDamage(formula)}${healingMax ? ' (dice at their maximum)' : ''}`,
      };
    }
    const overchargeOk = ofType(applied, 'overcharge').some((a) =>
      spellMatches(spell, a.modifier.spells, devoted),
    );
    // Collapsed keeps its own message; then other conditions; then the level.
    const blocked =
      band === 'Collapsed'
        ? castProblem(now.magicka, 0, band)
        : (cantAct ??
          silenced ??
          castingBlocked ??
          (tooHigh ? `Too high for your level: ${tooHigh}` : null) ??
          boundWeaponProblem(spell));
    return [
      {
        spell,
        known,
        proficient,
        hitParts,
        hitBonus: hitParts ? sumParts(hitParts) : null,
        saveDCParts: dcParts,
        saveDC: dcParts ? sumParts(dcParts) : null,
        damage: spell.damage.map((d) => {
          const base = spellDamage(d);
          const formula = { ...base, parts: [...base.parts, ...damageExtra] };
          return { damage: d, formula, text: formatDamage(formula) };
        }),
        cost,
        costParts,
        critMin: spellCritMin,
        healing,
        overcharge: overchargeOk && cost > 0 ? { extraCost: Math.ceil(cost / 2) } : null,
        overchargeKinds: spellOvercharges(spell),
        autoHit:
          ofType(applied, 'spellAutoHit').find((a) =>
            spellMatches(spell, a.modifier.spells, devoted),
          )?.feature.name ?? null,
        sneakAttack: spell.attack === 'melee' ? spellSneakAttack : null,
        durationTimes: ofType(applied, 'durationMultiplier')
          .filter((a) => spellMatches(spell, a.modifier.spells, devoted))
          .reduce((n, a) => n * a.modifier.value, 1),
        notes: [
          ...notesFor(applied, 'spell', { spell }, devoted),
          // Binder, Bound Commander: summons and bound items last longer.
          ...ofType(applied, 'durationMultiplier')
            .filter((a) => spellMatches(spell, a.modifier.spells, devoted))
            .map(
              (a) =>
                `${a.feature.name}: lasts ${a.modifier.value === 2 ? 'twice' : `${a.modifier.value} times`} as long${spell.durationTurns ? ` (${spell.durationTurns * a.modifier.value} rounds instead of ${spell.durationTurns})` : ''}`,
            ),
        ],
        mastery,
        freeCasts: [
          ...(mastery === 'shortRest'
            ? [
                freeCastView(
                  SPELL_MASTERY_KEY,
                  'Spell Mastery',
                  { max: 1, reset: 'short' },
                  blocked,
                  false,
                ),
              ]
            : []),
          ...freeCastFeatures
            .filter(({ result }) => spellMatches(spell, result.spells, devoted) && !tooHigh)
            .map(({ feature, result }) =>
              freeCastView(
                feature.key,
                feature.name,
                featureUses(feature, applied, usesCtx) ?? { max: 1, reset: 'long' },
                blocked,
                !!result.overcharged,
              ),
            ),
        ],
        tooHigh,
        // Then the magicka cost.
        castProblem: blocked ?? castProblem(now.magicka, cost, band),
      },
    ];
  });

  const labelOf = (id: string): string =>
    data.skills.skills.find((s) => s.id === id)?.name ??
    data.spells.spells.find((s) => s.id === id)?.name ??
    data.shouts.find((s) => s.id === id)?.name ??
    id;
  const picksText = (featureLevel: number, name: string): string[] =>
    levels.picks
      .filter((p) => p.feature.level === featureLevel && p.feature.feature.name === name)
      .flatMap((p) => (p.values.length ? [p.values.map(labelOf).join(', ')] : []));

  const whenText = (w: FeatureWhen): string => {
    if (w.startsWith('toggle:')) {
      const id = w.slice('toggle:'.length);
      return `while ${features.find((x) => x.id === id)?.name ?? id} is on`;
    }
    return WHEN_TEXT[w] ?? w;
  };
  const resolveDice = (r: FeatureResult): FeatureResult =>
    r.type === 'roll' ? { ...r, dice: byLevel(r.dice, level) ?? '1d4' } : r;
  const upgraded = (f: ActiveFeature, r: FeatureResult): FeatureResult =>
    r.type === 'techniques' ? { ...r, options: upgradedTechniques(f, r.options, applied) } : r;
  const toggledOn = new Set(features.filter((f) => isToggleOn(f, toggles)).map((f) => f.id));
  const featureViews = features.map((f): FeatureView => {
    const e = f.effect;
    const limits = featureUses(f, applied, usesCtx);
    const used = state.powerUses[f.key] ?? 0;
    const uses = limits
      ? { max: limits.max, used, left: Math.max(0, limits.max - used), reset: limits.reset }
      : null;
    const cost = featureCost(f, applied);
    const on = isToggleOn(f, toggles);
    const results = (e.result ?? []).map((r) => upgraded(f, resolveDice(r)));
    const freeCast = results.find((r) => r.type === 'freeCast');
    // Scroll Hoard: any known spell up to its level.
    const freeScroll = results.find((r) => r.type === 'freeScroll');
    const freeCastSpells = freeCast
      ? spells
          .filter((s) => spellMatches(s.spell, freeCast.spells, devoted) && !s.tooHigh)
          .map((s) => ({ id: s.spell.id, name: s.spell.name }))
      : freeScroll
        ? spells
            .filter((s) => s.spell.levelRank <= SPELL_LEVEL_RANK[freeScroll.maxLevel])
            .map((s) => ({ id: s.spell.id, name: s.spell.name }))
        : [];
    const dcs = [
      ...results.flatMap((r) => (r.type === 'dc' ? [dcOf(r.dc)] : [])),
      ...(e.modifiers ?? []).flatMap((m) => (m.type === 'dc' ? [dcOf(m.dc)] : [])),
      ...optionSources.flatMap((o) =>
        o.feature.key === f.key && o.dc && !o.perDie ? [dcOf(o.dc)] : [],
      ),
    ];
    const problem = (() => {
      if (e.kind === 'inPlay' || e.kind === 'passive') return null;
      if (e.kind === 'toggle' && on) return null;
      if (e.kind !== 'reaction' && cantAct) return cantAct;
      if (uses && uses.left <= 0) {
        return `Used up until your next ${uses.reset === 'short' ? 'short or long' : 'long'} rest`;
      }
      if (e.action === 'shortRest') return 'Use it when you take a short rest';
      if (cost.fatigue && now.fatigue < cost.fatigue) {
        return `Not enough fatigue (needs ${cost.fatigue}, you have ${now.fatigue})`;
      }
      if (cost.magicka && now.magicka < cost.magicka) {
        return `Not enough magicka (needs ${cost.magicka}, you have ${now.magicka})`;
      }
      // A free cast is still a spell.
      if (freeCast && silenced) return silenced;
      if (e.requires?.length && !whenHolds(e.requires, conditions, toggledOn)) {
        return `Only ${e.requires.map(whenText).join(' and ')}`;
      }
      // Refused while these hold, unless a feature allows it (Iron Hide: Battle Fury in
      // heavy armor).
      const allowed = ofType(applied, 'allowInHeavyArmor').some((a) => a.modifier.feature === f.id);
      const refused = (e.refusedWhen ?? []).find(
        (w) =>
          !(w === 'heavyArmor' && allowed) &&
          (whenHolds([w], conditions, toggledOn) || (w === 'heavyArmor' && heavyOn)),
      );
      if (refused) return `Not ${whenText(refused)}`;
      if ((freeCast || freeScroll) && !freeCastSpells.length) {
        return 'You know no spell it can be used on';
      }
      if (
        e.followUp?.length &&
        results.some((r) => r.type === 'reroll' || r.type === 'succeed' || r.type === 'critical')
      ) {
        return `Use it from ${e.followUp.map((k) => (k === 'attack' ? 'an attack' : `a ${k}`)).join(' or ')} result`;
      }
      if (results.some((r) => r.type === 'bindFromScroll')) {
        return 'Use it when you enchant: Enchant… on a filled soul gem offers your scrolls’ spells';
      }
      if (results.some((r) => r.type === 'longSummon') && !summonsOf(state.effects).length) {
        return 'You have no summoned creature';
      }
      if (results.some((r) => r.type === 'companionStands')) {
        return 'Offered in Creatures when a companion drops to 0 Health';
      }
      if (results.some((r) => r.type === 'voiceKept')) {
        return 'Tick it when you shout three words';
      }
      if (results.some((r) => r.type === 'halveDamage')) {
        return 'Use it from the Health Damage control';
      }
      if (results.length && results.every((r) => r.type === 'damageOption')) {
        return 'Add it to a hit’s damage in Attacks';
      }
      return null;
    })();
    return {
      key: f.key,
      id: f.id,
      source: f.source,
      origin: f.origin,
      name: f.name,
      text: f.text,
      ...(f.level !== null ? { level: f.level, picks: picksText(f.level, f.name) } : {}),
      kind: e.kind,
      automated: automated(e),
      uses,
      action: e.action ?? null,
      cost,
      on,
      choice: on ? toggles[f.key] || null : null,
      choiceKind: e.choice ?? null,
      fortifies: (e.modifiers ?? []).flatMap((m) =>
        m.type === 'fortify' && (m.target === 'health' || m.target === 'fatigue')
          ? [{ target: m.target, amount: m.amount }]
          : [],
      ),
      duration: featureDuration(f, applied),
      trigger: e.trigger ?? null,
      reason: e.reason ?? null,
      results,
      onEnd: e.onEnd ?? [],
      dcs,
      laterDamage: laterDamage.filter((l) => l.featureKey === f.key),
      rollButtons: on
        ? ofType(applied, 'rollButton')
            .filter((a) => a.feature.key === f.key)
            .map((a) => ({ label: a.modifier.label, dice: a.modifier.dice }))
        : [],
      freeCastSpells,
      freesVoice: (e.modifiers ?? []).some((m) => m.type === 'voiceEachTurn'),
      followUp: e.followUp ?? [],
      problem,
    };
  });

  const voice = voiceState(state.powerUses);
  const voiceEachTurn = !!hasModifier(applied, 'voiceEachTurn');
  const keeper = featureViews.find((f) => f.results.some((r) => r.type === 'voiceKept'));
  const voiceDC = (save: string): FeatureDCView => {
    const parts: RollPart[] = [
      { label: 'Base', value: 8 },
      { label: 'Prof', value: prof },
      { label: 'End', value: mods.endurance },
    ];
    return { label: `${save} save (Voice DC)`, value: sumParts(parts), parts };
  };
  const shouts: ShoutView[] = levels.shouts.flatMap((id): ShoutView[] => {
    const shout = data.shouts.find((s) => s.id === id);
    if (!shout) return [];
    const once = oncePerLongRest(shout);
    const used = once && (state.powerUses[shoutKey(id)] ?? 0) > 0;
    const words = ([1, 2, 3] as const).filter((w) => w <= levels.shoutWords);
    return [
      {
        shout,
        oncePerLongRest: once,
        used,
        dc: shout.save && shout.save !== '—' ? voiceDC(shout.save) : null,
        options: words.map((w) => {
          const text = shoutText(shout, w);
          const base = shoutDice(text);
          const bonuses = base ? shoutDiceBonuses(applied, id) : [];
          return {
            words: w,
            text,
            dice: base && [base, ...bonuses.map((b) => b.dice)].reduce(addDice),
            bonus: bonuses.length
              ? bonuses.map((b) => `+${b.dice} (${b.label})`).join(', ')
              : null,
            voice: voiceAfterShout(shout, w, voiceEachTurn),
          };
        }),
        // Not Silence: a shout isn't a spell. Gagged or underwater is for the table.
        problem:
          cantAct ??
          (voice ? `Your Voice is ${VOICE_TEXT[voice].toLowerCase()}` : null) ??
          (used ? 'Used: again after a long rest' : null),
      },
    ];
  });

  const trollkinMod = birthsign.modifiers.find((m) => m.type === 'fireDamageTaken');
  const trollkin: Trollkin | null = trollkinMod
    ? { value: Math.floor(level / 2), label: 'Trollkin' }
    : null;
  const netDefenses = DAMAGE_TYPES.map((type) => ({
    type,
    net: netDefense(type, defenses, trollkin),
  })).filter(({ net }) => net.sources.length || net.notes.length);
  const conditionImmune: Partial<Record<ConditionId, string>> = {};
  for (const a of ofType(applied, 'conditionImmune')) {
    for (const c of a.modifier.conditions) conditionImmune[c] ??= a.feature.name;
  }

  const shieldItem = equipped.find(({ entry }) => entry.shield);
  const repairFeature = (key: 'neverFails' | 'freeOnShortRest' | 'bonusAction') =>
    ofType(applied, 'repair').find((a) => a.modifier[key])?.feature.name ?? null;
  const armorFloor = ofType(applied, 'armorFloor')[0];

  const neededRace =
    subclass?.requiresRace && subclass.requiresRace !== race.id
      ? (data.races.find((r) => r.id === subclass.requiresRace)?.name ?? null)
      : null;

  const initiative = initiativeParts(mods.agility);
  return {
    race,
    cls,
    birthsign,
    subclass,
    subclassNotice: neededRace
      ? `Only ${neededRace}s can be a ${subclass!.name}. Yours keeps working; level down to 2 and up again to pick another specialty.`
      : null,
    levels,
    healthByLevel: healthLevels,
    magickaByLevel: magickaLevels,
    shouts,
    creatureOwner: creatureOwner(character.name, level, prof, applied),
    bound: boundEffects(state.effects).map((b): BoundView => ({
      id: b.id,
      name: BOUND[b.bound].name,
      source: b.source,
      duration: b.duration,
      detail: boundDetail(b.bound, equipped, b.id, best.boundAs),
      replaced: items.flatMap((i) =>
        gear.setAside[i.id] === BOUND[b.bound].name ? [entryOf(i, catalog)?.name ?? 'an item'] : [],
      ),
    })),
    setAside: gear.setAside,
    wornEnchantments: wornEnchantments(
      constant,
      {
        attribute: (id) => data.skills.attributes.find((a) => a.id === id)?.name ?? id,
        skill: (id) => data.skills.skills.find((s) => s.id === id)?.name ?? id,
      },
      unblindedBy,
    ),
    applied,
    defenses,
    netDefenses,
    trollkin,
    conditionImmune,
    diseases: diseaseEffects(state.effects).map(diseaseView),
    featureNotes: {
      initiative: notesFor(applied, 'initiative'),
      ac: notesFor(applied, 'ac'),
      damage: notesFor(applied, 'damage'),
      attack: notesFor(applied, 'attack'),
      item: notesFor(applied, 'item'),
      check: notesFor(applied, 'check'),
      shout: notesFor(applied, 'shout'),
    },
    voice: { state: voice, text: VOICE_TEXT[voice] },
    voiceKeeper:
      keeper && (!keeper.uses || keeper.uses.left > 0)
        ? { key: keeper.key, name: keeper.name }
        : null,
    priceDiscount: priceDiscountOf(features),
    attacksPerAction: attacksPerAction(applied),
    exertions,
    block:
      shield || parryWeapon
      ? {
          parts: blockParts,
          modes: checkModes(shield || !parry ? 'agility' : parry.modifier.attribute, 'block'),
          bashHit: withoutZeros(
            [
              { label: 'Str', value: mods.strength },
              { label: 'Prof', value: profs.skills.has('block') ? prof : 0 },
              ...bonusParts(applied, 'attackBonus'),
              { label: 'Fatigue', value: fatigueMod ?? 0 },
            ],
            ['Str'],
          ),
          // A bash is a Strength melee attack (Reckless Attack); it has no weapon of its own.
          bashModes: attackModes({ skill: 'Blunt Weapon', hands: 1 } as Weapon),
          bash: shield
            ? {
                dice: parseDice(shieldBashDice(shield.shield!.type)),
                parts: [{ label: 'Str', value: mods.strength }],
              }
            : null,
        }
      : null,
    heavyArmorFatigue,
    potionBonus: potent ? { value: prof, label: potent.feature.name } : null,
    halveDamage:
      features.find((f) => (f.effect.result ?? []).some((r) => r.type === 'halveDamage'))?.name ??
      null,
    tempHealth: state.tempHealth ?? 0,
    sexLabel: character.sex === 'male' ? 'Male' : 'Female',
    level,
    proficiencyBonus: prof,
    movement: movementWithLoad(mods.speed, tier, sumParts(bonusParts(applied, 'movement'))),
    modifiers,
    attributes,
    mods,
    pools: { health: pool('health'), magicka: pool('magicka'), fatigue: pool('fatigue') },
    fatigueBand: band,
    fatigueMod,
    fatigueRecovery: fatigueRecovery(mods.endurance, tier, [
      ...itemRegenParts(constant),
      ...regenEffects(state.effects).map((e) => ({ label: e.source, value: e.amount })),
    ]),
    encumbrance: {
      ...carry,
      weight,
      effects: (data.rules.encumbrance.find((e) => e.tier === tier)?.effects ?? '').replace('None', ''),
    },
    ac: {
      total: sumParts(acParts),
      parts: acParts,
      pieces: worn.map((p) => ({ name: p.name ?? p.slot, points: p.armorPoints, durability: p.durability ?? null })),
      shield: shieldItem
        ? {
            name: shieldItem.entry.name,
            ac: shieldItem.entry.shield!.ac,
            durability: durabilityOf(shieldItem.entry, shieldItem.item),
          }
        : null,
      armorPoints: wornPoints,
      armorBonus: armorBonus(wornPoints),
    },
    repair: {
      neverFails: repairFeature('neverFails'),
      freeOnShortRest: repairFeature('freeOnShortRest'),
      bonusAction: repairFeature('bonusAction'),
      armorFloor: armorFloor
        ? { value: armorFloor.modifier.value, label: armorFloor.feature.name }
        : null,
    },
    alchemy: {
      proficient: alchemySkill?.proficient ?? false,
      knownCount: trainingKnownCount(alchemySkill?.proficient ?? false, level),
      checkParts: alchemySkill?.parts ?? [],
    },
    initiative: {
      parts: initiative,
      bonus: sumParts(initiative),
      modes: featureModes(applied, 'initiative'),
    },
    skills,
    passives,
    proficiencies: profs,
    proficiencySources: profSources,
    magicAccess,
    attacks,
    laterDamage,
    spells,
    features: featureViews,
    hitDice: {
      die: cls.hitDie,
      available: hitDiceAvailable(level, state.resources?.hitDiceSpent ?? 0),
      total: level,
    },
    actProblem: cantAct,
    conditions: active.map((c) => {
      const rule = conditionRules.find((r) => r.id === c.id);
      return {
        id: c.id,
        name: rule?.name ?? c.id,
        text: rule?.text ?? '',
        source: c.source,
        from: c.from,
        duration: c.duration,
      };
    }),
    conditionRules,
    attackModes: attackModes(),
    checkNotes: checkNotes(conditionIds),
  };
}
