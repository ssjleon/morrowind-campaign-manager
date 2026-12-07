/** public/data/spells.json: the Spellbook. */
import { AttributeId, SourcedFile, SpellLevel, SpellSchool } from './common';

export interface SpellSchoolInfo {
  name: SpellSchool;
  /** The attribute used for hit rolls and save DCs with this school. */
  attribute: AttributeId;
}

export interface StartingSpell {
  /** Spell display name. */
  spell: string;
  school: SpellSchool;
  /** Matches Spell.id. */
  id: string;
}

export interface Spell {
  id: string;
  name: string;
  school: SpellSchool;
  /** Spells come in groups of related effects, e.g. several strengths of one effect. */
  group: string;
  groupDescription: string;
  level: SpellLevel;
  /** Magicka cost. */
  magicka: number;
  castTime: '1 action' | '1 bonus action' | '1 reaction';
  price: number;
  description: string;
  /** `level` as a number, 1 (Novice) to 5 (Master), for sorting and comparing. */
  levelRank: number;
  startingSpell: boolean;
}

export interface SpellsData extends SourcedFile {
  levels: SpellLevel[];
  schools: SpellSchoolInfo[];
  rules: { hitRoll: string; spellSaveDC: string };
  startingSpells: StartingSpell[];
  spells: Spell[];
}
