/** public/data/skills.json: attributes and skills. */
import { AttributeId, SourcedFile } from './common';

export interface AttributeInfo {
  id: AttributeId;
  name: string;
  abbr: string;
  /** What it affects, in the Basic Rules' words (shown by `<app-info-tip>`). */
  description: string;
}

/** Health, Magicka and Fatigue, explained like the attributes. */
export interface DerivedAttributeInfo {
  id: 'health' | 'magicka' | 'fatigue';
  name: string;
  description: string;
}

export type SkillCategory = 'combat' | 'armor' | 'magic' | 'additional';

export interface Skill {
  /** Kebab-case id, e.g. "long-blade". */
  id: string;
  /** Display name, e.g. "Long Blade". Races refer to skills by this name. */
  name: string;
  /** The attribute(s) the skill can use. */
  attributes: AttributeId[];
  category: SkillCategory;
  description: string;
}

export interface SkillsData extends SourcedFile {
  attributes: AttributeInfo[];
  derivedAttributes: DerivedAttributeInfo[];
  attributeOrder: AttributeId[];
  modifierFormula: string;
  /** [lowest, highest] allowed attribute score. */
  scoreRange: [number, number];
  skills: Skill[];
}
