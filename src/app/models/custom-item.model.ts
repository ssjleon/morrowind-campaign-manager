/**
 * Custom items: items the DM writes themselves (campaigns, part 6). They live in the DM's
 * library, users/{uid}/customItems/{id}, and only the DM reads or changes them there.
 *
 * Offering one stores a FULL COPY in the offer, and accepting it puts that copy on the
 * inventory document (`InventoryItem.custom`), so later edits in the library never change an
 * item somebody already has. rules/custom-items.ts turns the copy into a CatalogEntry, and
 * from there it works like any other item of its category.
 *
 * A null means "none": the item has no such value, exactly like Armory items without one.
 */
import type { ApparatusKind } from '../rules/alchemy';
import { ArmorType, AttributeId } from './common';
import { CustomEnchantment } from './inventory.model';
import { ClothingQuality, ClothingSlot, ItemArmorSlot, PotionQuality } from './items.model';
import { PotionEffect } from './potion.model';
import { WeaponSkill } from './weapons.model';

export interface CustomWeaponStats {
  /** A weapons.json type name ("Longsword"). */
  type: string;
  skill: WeaponSkill;
  damageDie: string;
  /** A weapons.json material name, or null. */
  material: string | null;
  materialBonus: number;
  versatileDie: string | null;
  hands: 1 | 2;
  /** Light, Keen, Versatile, Reach, Loading, Tool, Ammunition, Thrown. */
  properties: string[];
  range: { normal: number; long: number } | null;
  /** null = the skill's usual attribute. */
  damageAttribute: AttributeId | null;
  /** Counts as silver-grade; false = a normal weapon. */
  silverGrade: boolean;
  /** Always null for thrown weapons. */
  durability: number | null;
}

export interface CustomAmmunitionStats {
  kind: 'Arrow' | 'Bolt';
  /** Text like the Armory's: "+1", "1 damage total". */
  damageBonus: string;
  material: string | null;
  silverGrade: boolean;
}

export interface CustomArmorStats {
  /** 'gauntlets' is a pair in one item, 'gauntlet-right' fits the right hand only. */
  slot: ItemArmorSlot;
  /** Helms only: an open one. Missing (older items) = closed. */
  open?: boolean;
  /** null: a piece that isn't armor (a cloth bracer). */
  type: ArmorType | null;
  /** Per piece. */
  armorPoints: number;
  material: string | null;
  /** Material rating R: decides what spells it can hold. */
  rating: number | null;
  durability: number | null;
}

export interface CustomShieldStats {
  type: ArmorType;
  ac: number;
  tower: boolean;
  material: string | null;
  rating: number | null;
  durability: number | null;
}

export interface CustomClothingStats {
  slot: ClothingSlot;
  quality: ClothingQuality | null;
}

export interface CustomPotionStats {
  /** Poisons always have one: their save DC follows it. */
  quality: PotionQuality | null;
  /** Empty: the description says what it does. */
  effects: PotionEffect[];
}

export interface CustomIngredientStats {
  /** 1 to 4 effects, in order. */
  effects: string[];
  where: string | null;
}

export interface CustomScrollStats {
  spellId: string;
  /** Strength and duration, never above the spell's (as rules/enchanting.ts scales them). */
  magnitude: string | number | null;
  duration: string | number | null;
  saveDC: number;
  spellAttack: number;
}

export type CustomToolStats =
  | { tool: 'apparatus'; apparatus: ApparatusKind; grade: string }
  /** `always`: picks any lock with no roll (only a copy of the Skeleton Key). */
  | { tool: 'lockpick' | 'probe'; bonus: number; uses: number; always?: true }
  | { tool: 'repair tool'; multiplier: number; uses: number }
  /** `holdsUpTo` null: no limit written (Azura's Star). `reusable`: emptied, not used up. */
  | { tool: 'soul gem'; holdsUpTo: number | null; reusable: boolean };

export interface CustomOtherStats {
  /** Can't be sold or damaged, and Drop asks first. Off: an ordinary item. */
  questItem: boolean;
  /** A letter, a book, an inscription: shown with Read. */
  text: string;
}

/** What each category stores on top of the shared fields. */
export interface CustomStats {
  weapon: CustomWeaponStats;
  ammunition: CustomAmmunitionStats;
  armor: CustomArmorStats;
  shield: CustomShieldStats;
  clothing: CustomClothingStats;
  potion: CustomPotionStats;
  poison: CustomPotionStats;
  ingredient: CustomIngredientStats;
  scroll: CustomScrollStats;
  tool: CustomToolStats;
  other: CustomOtherStats;
}

export type CustomCategory = keyof CustomStats;

/**
 * An enchantment on a custom item: one or two Spellbook spells (the same shape players make),
 * or an Armory item's enchantment, used unchanged.
 */
export type CustomItemEnchantment =
  ({ from: 'spells' } & CustomEnchantment) | { from: 'armory'; itemId: string };

export interface CustomItemBase {
  /** 1-60 characters. */
  name: string;
  /** At most 2000 characters. */
  description: string;
  /** Pounds; null = none given (counts as 0). */
  weight: number | null;
  /** Gold; null = no price (it can't be sold). */
  price: number | null;
  /** Weapons, ammunition, armor, shields and clothing only; null for the rest. */
  enchantment: CustomItemEnchantment | null;
}

export type CustomItem = {
  [C in CustomCategory]: CustomItemBase & { category: C; stats: CustomStats[C] };
}[CustomCategory];

/** The custom item of one category. */
export type CustomItemOf<C extends CustomCategory> = Extract<CustomItem, { category: C }>;

/** users/{uid}/customItems/{id}. */
export interface SavedCustomItem {
  item: CustomItem;
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** The catalogId of every custom item (its entry comes from `custom`, not the Armory). */
export const CUSTOM_ITEM_ID = 'custom-item';

export const CUSTOM_NAME_MAX = 60;
export const CUSTOM_DESCRIPTION_MAX = 2000;
export const CUSTOM_TEXT_MAX = 5000;
