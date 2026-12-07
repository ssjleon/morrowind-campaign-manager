/** public/data/creatures.json: the Bestiary (creatures and NPCs). */
import { AttributeId, AttributeScores, NamedText, SourcedFile, SpellLevel } from './common';

/**
 * The stat block shared by creatures and NPCs. Text fields such as `saves` and
 * `skills` are printed as in the rulebook; null means the line is left out.
 */
export interface StatBlock {
  level: number;
  ac: number;
  acText: string;
  health: number;
  speed: string;
  attributes: AttributeScores;
  saves: string | null;
  skills: string | null;
  immunities: string | null;
  resistances: string | null;
  weaknesses: string | null;
  senses: string | null;
  languages: string | null;
  actions: NamedText[];
}

export type CreatureFamily = 'Undead' | 'Daedra' | 'Dwemer' | 'Beasts' | 'Goblins' | 'Sixth House';

export interface Creature extends StatBlock {
  id: string;
  name: string;
  family: CreatureFamily;
  expansion: 'Bloodmoon' | 'Tribunal' | null;
  size: 'Small' | 'Medium' | 'Large' | 'Huge';
  type: string;
  /** Name of the spell that summons it, if any. */
  summonedBy: string | null;
  summonLevel: SpellLevel | null;
  description: string;
  healthText: string;
  magicka: number | null;
  fatigue: number;
  /** Missing on a few creatures that have no traits. */
  traits?: NamedText[];
  soul: string | null;
  drops: string | null;
}

/** A known spell on an NPC: [name with cost and level, effect text]. */
export type NpcSpell = [name: string, text: string];

export interface NpcStats extends StatBlock {
  class: string;
  race: string;
  gear: string;
  fatigue: number;
  passivePerception: number;
  traits: NamedText[];
  racialTraits: NamedText[];
  reactions: NamedText[];
  spells: NpcSpell[];
}

/** One rank of a generic NPC template, e.g. a guard at a given level. */
export interface NpcRank extends NpcStats {
  rank: string;
  /** True for the rank most commonly met. */
  main: boolean;
  magicka: number;
}

export interface NpcTemplate {
  id: string;
  name: string;
  group: 'Common' | 'Combat' | 'Stealth' | 'Magic';
  /** Which kinds of NPC this template stands in for. */
  covers: string;
  description: string;
  services: string | null;
  ranks: NpcRank[];
}

export interface NamedNpc extends NpcStats {
  id: string;
  name: string;
  group: 'Main quest' | 'Great Houses' | 'Guilds';
  faction: string | null;
  /** Essential NPCs are needed for the main quest. */
  essential: boolean;
  description: string;
  services: string | null;
  /** A number, or text for unusual cases. */
  magicka: number | string;
}

export interface CreaturesData extends SourcedFile {
  attributeOrder: AttributeId[];
  creatures: Creature[];
  npcTemplates: NpcTemplate[];
  namedNpcs: NamedNpc[];
}
