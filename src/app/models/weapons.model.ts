/** public/data/weapons.json: weapons and ammunition from the Armory. */
import { AttributeId, ContentSource, SourcedFile } from './common';

/** 'Hand-to-hand' is only used by unarmed strikes (rules/unarmed.ts), never in weapons.json. */
export type WeaponSkill =
  'Short Blade' | 'Long Blade' | 'Axe' | 'Blunt Weapon' | 'Spear' | 'Marksman' | 'Hand-to-hand';

export interface WeaponMaterial {
  name: string;
  damageBonus: number;
  /** Silver-grade weapons can hurt creatures that resist normal weapons. */
  silverGrade: boolean;
}

export interface WeaponType {
  name: string;
  skill: WeaponSkill;
  damageDie: string;
  hands: 1 | 2;
  properties: string[];
  /** Overrides the skill's usual attribute for damage; null to use the skill's. */
  damageAttribute: AttributeId | null;
}

export interface Weapon {
  id: string;
  name: string;
  /** Matches WeaponType.name. */
  type: string;
  /** Matches WeaponMaterial.name. */
  material: string;
  skill: WeaponSkill;
  damageDie: string;
  materialBonus: number;
  /** Damage die when wielded two-handed, for Versatile weapons. */
  versatileDie: string | null;
  hands: 1 | 2;
  properties: string[];
  silverGrade: boolean;
  /** Normal and long range in feet, for ranged and thrown weapons. */
  range: { normal: number; long: number } | null;
  damageAttribute: AttributeId | null;
  weight: number;
  durability: number | null;
  price: number;
  source: ContentSource;
  /** True when the price was changed from the original game's. */
  priceAdjusted: boolean;
}

export interface Ammunition {
  id: string;
  name: string;
  kind: 'Arrow' | 'Bolt';
  /** Text such as "+1" or "1 damage total". */
  damageBonus: string;
  silverGrade: boolean;
  weight: number;
  price: number;
  source: ContentSource;
}

export interface WeaponsData extends SourcedFile {
  rules: {
    damage: string;
    /** Which attribute each weapon skill uses, as rulebook text. */
    attributeBySkill: Record<WeaponSkill | 'Hand-to-hand', string>;
    powerAttackCost: Record<string, number>;
  };
  materials: WeaponMaterial[];
  types: WeaponType[];
  weapons: Weapon[];
  ammunition: Ammunition[];
}
