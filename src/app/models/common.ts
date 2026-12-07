/** Types shared by several rules data files. */

/** The eight attributes, in the order the rulebooks list them. */
export type AttributeId =
  | 'strength'
  | 'intelligence'
  | 'willpower'
  | 'agility'
  | 'speed'
  | 'endurance'
  | 'personality'
  | 'luck';

/** One score per attribute, e.g. a creature's stat block or a character's rolled scores. */
export type AttributeScores = Record<AttributeId, number>;

export type Specialization = 'Combat' | 'Magic' | 'Stealth';

export type HitDie = 'd8' | 'd10' | 'd12';

export type ArmorType = 'Light' | 'Medium' | 'Heavy';

export type SpellSchool =
  'Alteration' | 'Conjuration' | 'Destruction' | 'Illusion' | 'Mysticism' | 'Restoration';

export type SpellLevel = 'Novice' | 'Apprentice' | 'Journeyman' | 'Expert' | 'Master';

/** Which game an item comes from: base game, Bloodmoon, or Tamriel Rebuilt. */
export type ContentSource = 'Morrowind' | 'BM' | 'TR';

/** A named block of rules text: traits, actions, class features and so on. */
export interface NamedText {
  name: string;
  text: string;
}

/** A named rule with a level at which it is gained. */
export interface LevelFeature extends NamedText {
  level: number;
}

/** Every data file starts with the rulebook it was transcribed from. */
export interface SourcedFile {
  source: string;
}
