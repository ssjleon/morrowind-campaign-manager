/** public/data/classes.json: classes, subclasses, caster tracks and shouts. */
import {
  AttributeId,
  HitDie,
  LevelFeature,
  SourcedFile,
  Specialization,
  SpellLevel,
} from './common';

export type CasterTrackName = 'Full' | 'Half' | 'Minor';

export interface CasterTracks {
  levels: SpellLevel[];
  note: string;
  /**
   * For each track, the class level at which each spell level (same order as `levels`)
   * can first be learned. null means the track never reaches that spell level.
   */
  tracks: Record<CasterTrackName, (number | null)[]>;
}

export interface Subclass {
  id: string;
  name: string;
  description: string;
  grants: string;
  features: LevelFeature[];
}

/** A Bard tale: [name, earliest level it can be picked, rules text]. */
export type BardTale = [name: string, level: number, text: string];

export interface CharacterClass {
  id: string;
  name: string;
  description: string;
  specialization: Specialization;
  hitDie: HitDie;
  favoredAttributes: AttributeId[];
  /** Proficiencies, as rulebook text. */
  proficiencies: { armor: string; weapons: string; magic: string; skills: string };
  /** null for classes that only get Novice spells without proficiency. */
  casterTrack: CasterTrackName | null;
  features: LevelFeature[];
  subclassTitle: string;
  subclasses: Subclass[];
  /** Only the Bard: explains tales, which replace subclasses. */
  talesIntro?: string;
  tales?: BardTale[];
}

export interface ShoutRule {
  title: string;
  text: string;
}

export interface Shout {
  id: string;
  name: string;
  /** The three dragon words. */
  words: string;
  category: 'Damage' | 'Utility';
  availableTo: 'Both' | 'Tongue' | 'Graybeard';
  /** The saving throw attribute, or "—" when there is none. */
  save: string;
  effects: { oneWord: string; twoWords: string; threeWords: string };
  note: string | null;
}

export interface ClassesData extends SourcedFile {
  casterTracks: CasterTracks;
  favoredAttributesRule: string;
  classes: CharacterClass[];
  shoutRules: ShoutRule[];
  shouts: Shout[];
}
