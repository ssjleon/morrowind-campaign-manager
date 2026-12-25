/** public/data/races.json: playable races. */
import { AttributeId, NamedText, SourcedFile } from './common';
import { WithFeatureEffect } from './feature-effect.model';

export type Sex = 'male' | 'female';

export interface SkillBonus {
  /** Skill display name, e.g. "Athletics" (matches Skill.name, not Skill.id). */
  skill: string;
  value: number;
}

export interface AttributeBonus {
  attribute: AttributeId;
  value: number;
}

export interface RaceTrait extends NamedText, WithFeatureEffect {
  /** Abilities are always on; powers are activated. */
  kind: 'ability' | 'power';
  /** How often a power can be used, e.g. "1 per long rest". */
  uses?: string;
}

export interface Race {
  id: string;
  name: string;
  description: string;
  skillBonuses: SkillBonus[];
  /** Attribute bonuses depend on the character's sex. */
  attributeBonuses: Record<Sex, AttributeBonus[]>;
  /** Percentage bonus to base magicka, added to birthsign percentages. */
  magickaPercent: number;
  immunities: string[];
  resistances: string[];
  weaknesses: string[];
  restrictions: string[];
  /** Argonian and Khajiit: no boots, shoes or closed helmets (rules/equipment.ts usableProblem). */
  beast?: true;
  traits: RaceTrait[];
}

export interface RacesData extends SourcedFile {
  notes: string;
  races: Race[];
}
