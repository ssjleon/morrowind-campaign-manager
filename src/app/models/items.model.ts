/**
 * public/data/items.json: the Armory's enchanted, unique and artifact items, clothing and
 * jewelry, potions, poisons, ingredients, tools and scrolls. It complements weapons.json
 * and armor.json (plain weapons, ammunition, armor pieces and shields): an enchanted item
 * names its plain item in `baseItem`.
 */
import { BoundId } from './character.model';
import { ArmorType, AttributeId, SourcedFile, SpellLevel, SpellSchool } from './common';
import { WeaponSkill } from './weapons.model';

export type ItemCategory =
  | 'weapon'
  | 'ammunition'
  | 'armor'
  | 'shield'
  | 'clothing'
  | 'potion'
  | 'poison'
  | 'scroll'
  | 'ingredient'
  | 'tool';

/** clothing also uses 'common' (plain, unenchanted clothes). */
export type ItemRarity = 'common' | 'generic' | 'unique' | 'artifact';

/**
 * strikes: goes off on every hit (one use). used: an action or bonus action (one use).
 * constant: always on while worn or held. special: no enchantment (a note instead).
 */
export type EnchantmentKind = 'strikes' | 'used' | 'constant' | 'special';

/** What a Demon, Fiend or Devil item puts on its user (EnchantmentBase.bound). */
export interface ItemBound {
  id: BoundId;
  rounds: number;
  shield?: { ac: number; resist: string; rounds: number };
}

/**
 * What a Constant enchantment does while the item is worn or held (rules/constant-items.ts).
 * `text` is what the sheet can't carry out: per-turn effects, reflecting spells, darkvision...
 */
export type ItemEffect =
  | { type: 'attribute'; attribute: AttributeId; amount: number }
  /** "Your Speed becomes 30." */
  | { type: 'setAttribute'; attribute: AttributeId; value: number }
  /** A maximum. */
  | { type: 'pool'; pool: 'health' | 'magicka' | 'fatigue'; amount: number }
  | { type: 'capacity'; amount: number }
  /** "You regain 1 fatigue at the start of each of your turns." */
  | { type: 'fatigueRegen'; amount: number }
  | { type: 'ac'; amount: number }
  /** To hit with this weapon, a weapon skill, or every attack roll (spells too). */
  | { type: 'hit'; amount: number; with: 'this' | 'all' | WeaponSkill }
  | { type: 'skill'; skill: string; amount: number }
  /** A one-click hint on saves: "against spells". */
  | { type: 'saveAdvantage'; against: string }
  /** Blinded, unless advantage on saves against spells or resistance to magic cancels it. */
  | { type: 'blinded' }
  /** A two-handed weapon type held in one hand. */
  | { type: 'oneHanded' }
  | { type: 'text'; text: string };

/** A die rolled on the target when a Strikes enchantment hits; type null = untyped. */
export interface StrikeDamage {
  dice: string;
  type: string | null;
}

/**
 * A die a Used enchantment rolls (damage, healing, temporary Health, fatigue or magicka
 * lost...); `type` says what it is ("fire", "Health regained"), null = untyped damage.
 * `onHit`: rolled only after its spell attack hits (and doubled on a critical).
 */
export interface UsedDice extends StrikeDamage {
  onHit?: true;
}

interface EnchantmentBase {
  kind: EnchantmentKind;
  text: string;
  /**
   * Strikes only: the dice rolled on the target on each hit, read from `text` (the
   * variant this item is, e.g. a Viper- blade's poison). Empty when nothing is rolled
   * (a save, a curse on the wielder...): the text says what happens.
   */
  strikeDamage?: StrikeDamage[];
  /**
   * Used only: the amount dice of the effect, read from `text` and checked by hand. Empty
   * when nothing is rolled or the dice are a chance (a d10 to reflect) or a distance.
   */
  usedDice?: UsedDice[];
  /** Constant only: everything else the text gives while worn, in the text's order. */
  effects?: ItemEffect[];
  /** Constant only: the damage defenses the text gives while worn (rules/defenses.ts). */
  defenses?: { defense: 'immunity' | 'resistance' | 'weakness'; to: string }[];
  /** Used only: using it lets you carry `amount` lb more for `rounds` rounds (Feather). */
  carry?: { amount: number; rounds: number };
  /** Used only: fatigue regained each turn, for `rounds` rounds. */
  fatigueRegen?: { amount: number; rounds: number };
  /**
   * Used only: using it puts a bound weapon or armor piece on for `rounds` rounds; Fiend and
   * Devil items also give `shield`: AC and resistance to an element for a few rounds.
   */
  bound?: ItemBound;
  /** Used only: the Bestiary creatures using it summons, each for `rounds` rounds. */
  summons?: { id: string; rounds: number }[];
  /** Used only: takes over a creature of at most `maxLevel` that fails its save. */
  control?: { rounds: number; maxLevel: number };
  /** Uses when fully charged (charge ÷ cost per use); null when it never runs out. */
  uses: number | null;
  saveDC: number | null;
  spellAttack: number | null;
}

/** Generic (shop) items: charge and cost per use from Morrowind. */
export interface GenericEnchantment extends EnchantmentBase {
  charge: number | null;
  costPerUse: number | null;
}

/** Unique items and artifacts: the uses as rulebook text, e.g. "10 (40/4)" or "—". */
export interface UniqueEnchantment extends EnchantmentBase {
  usesText: string;
}

export type Enchantment = GenericEnchantment | UniqueEnchantment;

interface ItemBase {
  id: string;
  name: string;
  /** Pounds; null where the book gives none (most clothing, potions, scrolls). */
  weight: number | null;
  /** Gold; null for items that can't be bought (Volendrung, Azura's Star). */
  price: number | null;
}

export interface EnchantedWeaponItem extends ItemBase {
  category: 'weapon';
  rarity: 'generic' | 'unique' | 'artifact';
  group?: string;
  /** An id in weapons.json weapons; missing for artifacts with weaponType instead. */
  baseItem?: string;
  /** Artifacts without a base weapon: a weapons.json types name, plus a damage bonus. */
  weaponType?: string;
  damageBonus?: number;
  enchantment: Enchantment;
  note?: string | null;
  silverGrade: boolean;
  where?: string;
}

export interface EnchantedAmmunitionItem extends ItemBase {
  category: 'ammunition';
  rarity: 'generic';
  group?: string;
  /** An id in weapons.json ammunition (arrows, bolts) or weapons (stars, darts). */
  baseItem: string;
  enchantment: Enchantment;
  note: string | null;
  silverGrade: boolean;
}

/**
 * Armor slots as items.json writes them: also 'gauntlets' (a left + right pair in one
 * item, each with these armor points) and 'gauntlet-right' (one gauntlet).
 */
export type ItemArmorSlot =
  | 'cuirass'
  | 'helm'
  | 'pauldron'
  | 'gauntlet'
  | 'greaves'
  | 'boots'
  | 'gauntlets'
  | 'gauntlet-right';

export interface EnchantedArmorItem extends ItemBase {
  category: 'armor';
  slot: ItemArmorSlot;
  /** Helms without a base item: open or closed (the others follow their base helm). */
  open?: boolean;
  rarity: 'generic' | 'unique' | 'artifact';
  /** "setId:slot" in armor.json, or null (e.g. a cloth bracer, see baseNote). */
  baseItem: string | null;
  baseNote?: string;
  /** null for pieces that aren't armor (a cloth bracer). */
  armorType: ArmorType | null;
  armorPoints: number;
  /** Only without a base item, when the book says which plain piece it is like. */
  durability?: number;
  wornAsPair?: boolean;
  enchantment: Enchantment;
  where?: string;
}

export interface EnchantedShieldItem extends ItemBase {
  category: 'shield';
  slot: 'shield';
  rarity: 'generic' | 'unique' | 'artifact';
  /** A shield id in armor.json; null for artifacts without one. */
  baseItem?: string | null;
  armorType: ArmorType;
  shieldAc: number;
  enchantment: Enchantment;
  where?: string;
}

export type ClothingSlot =
  'shirt' | 'pants' | 'skirt' | 'robe' | 'shoes' | 'belt' | 'gloves' | 'ring' | 'amulet';

export type ClothingQuality = 'Common' | 'Expensive' | 'Extravagant' | 'Exquisite';

export interface ClothingItem extends ItemBase {
  category: 'clothing';
  slot: ClothingSlot;
  rarity: ItemRarity;
  quality?: ClothingQuality;
  group?: string;
  /** A display name such as "Common Ring" (not an id). */
  baseItem?: string;
  enchantment?: Enchantment;
  where?: string;
}

export type PotionQuality = 'Bargain' | 'Cheap' | 'Standard' | 'Quality' | 'Exclusive';

export interface PotionItem extends ItemBase {
  category: 'potion';
  group: string;
  effect?: string;
  description: string;
  quality?: PotionQuality | null;
  /** Dice or a number, e.g. "1d6" or "5". */
  strength?: string;
  durationRounds?: number;
  /** Potion of Heroism: fatigue regained each turn, for `rounds` rounds. */
  fatigueRegen?: { amount: number; rounds: number };
  note?: string;
}

export interface PoisonItem extends ItemBase {
  category: 'poison';
  group: string;
  effect: string;
  description: string;
  quality: PotionQuality;
  strength: string;
  /** Rounds; missing for poisons that work at once (Poison: damage, once). */
  durationRounds?: number;
  poisonDC: number;
}

export interface IngredientItem extends ItemBase {
  category: 'ingredient';
  effects: string[];
  where: string;
}

export type ToolType =
  | 'alchemy apparatus'
  | 'lockpick'
  | 'probe'
  | 'repair tool'
  | 'soul gem'
  /** Blank Parchment: enchanted into a scroll (Cast Once). */
  | 'parchment';

export interface ToolItem extends ItemBase {
  category: 'tool';
  toolType: ToolType;
  grade?: string;
  description: string;
  /** "+1" for apparatus, a number for lockpicks and probes. */
  bonus?: string | number | null;
  uses?: number | null;
  /** The Skeleton Key: picks any lock that can be picked, with no roll. */
  alwaysOpens?: true;
  /** Where an artifact is found. */
  where?: string;
  multiplier?: number | null;
  /** Soul gems: the largest soul value it holds (null for Azura's Star: as a Grand gem). */
  holdsUpTo?: number | null;
  rarity?: 'artifact';
}

export interface ScrollItem extends ItemBase {
  category: 'scroll';
  /** An id in spells.json. */
  spellId: string;
  school: SpellSchool;
  spellLevel: SpellLevel;
  magickaCost: number;
  /** The Enchant check to read it: Novice 10 up to Master 18. */
  readDC: number;
  /** Bought and found scrolls: always 13 / +5. */
  saveDC: number;
  spellAttack: number;
  description: string;
}

export type Item =
  | EnchantedWeaponItem
  | EnchantedAmmunitionItem
  | EnchantedArmorItem
  | EnchantedShieldItem
  | ClothingItem
  | PotionItem
  | PoisonItem
  | IngredientItem
  | ToolItem
  | ScrollItem;

/** A row of the brewed-only table (Armory, "Effects not in the potion tables"). */
export interface BrewedEffectRow {
  /** The book's row name: "Poison, Damage Health", "Drain an attribute"... */
  effect: string;
  description: string;
  strengths: Record<PotionQuality, string>;
}

export interface ItemsData extends SourcedFile {
  scrollRules: { reading: string; sorcerer: string; bought: string };
  note: string;
  brewedEffects: BrewedEffectRow[];
  categories: ItemCategory[];
  items: Item[];
}
