/**
 * Which spells a character can learn (Classes, "Spell levels"): "Your class sets the
 * highest spell level you can learn in the schools you are proficient in. In any other
 * school you can only learn Novice spells, and you cast them without your proficiency bonus."
 *
 * - The class's schools use its caster track (classes.json `casterTracks`).
 * - A subclass's schools (from level 3) use the track in its grants (`schoolTrack`, e.g.
 *   Crusader: Restoration on the Minor track).
 * - A Bard tale's schools (Pilgrim: Road-Hardened: Restoration) use the tale's track (Half).
 * - The Bard's Learned (level 10) and Learned (2) (level 15) each add one school where
 *   Novice and Apprentice spells can be learned as if proficient. Learned is for learning
 *   only: those spells are cast without the proficiency bonus, so casting uses
 *   proficiencies().schools, which never includes Learned schools.
 *
 * Pure: no Angular.
 */
import {
  BardTale,
  CasterTrackName,
  CasterTracks,
  CharacterClass,
  Spell,
  SpellSchool,
  Subclass,
} from '../models';
import { SUBCLASS_LEVEL } from './proficiencies';

/** Learned: "Novice and Apprentice spells" (rank 2). */
export const LEARNED_MAX_RANK = 2;

export interface SpellLearner {
  cls: CharacterClass;
  subclass: Subclass | null;
  level: number;
  knownSpellIds: readonly string[];
  /**
   * The Bard's Learned schools, in the order picked (LevelState.learnedSchools, from the level
   * history); extra ones beyond what the level allows are ignored.
   */
  learnedSchools?: readonly SpellSchool[];
  /** The Bard's tales (LevelState.tales); a tale's `grants.schools` give access. */
  tales?: readonly BardTale[];
  casterTracks: CasterTracks;
}

/** How a school is reached, and the highest spell level (1 Novice ... 5 Master) there. */
export interface SchoolAccess {
  via: 'class' | 'subclass' | 'tale' | 'learned';
  track: CasterTrackName;
  maxRank: number;
}

export type LearnCheck = { ok: true; note: string | null } | { ok: false; reason: string };

/** The highest spell level (rank 1-5) a track allows at a class level; 0 for none yet. */
export function maxSpellRank(tracks: CasterTracks, track: CasterTrackName, level: number): number {
  let rank = 0;
  tracks.tracks[track].forEach((from, i) => {
    if (from !== null && from <= level) rank = i + 1;
  });
  return rank;
}

/** How many Learned schools the class has at this level (Bard: 1 at 10, 2 at 15). */
export function learnedSchoolCount(cls: CharacterClass, level: number): number {
  return cls.features.filter((f) => /^Learned\b/.test(f.name) && f.level <= level).length;
}

/** Every school with proficient learning, and how far. Other schools: Novice only. */
export function schoolAccess(learner: SpellLearner): Map<SpellSchool, SchoolAccess> {
  const { cls, subclass, level, casterTracks } = learner;
  const access = new Map<SpellSchool, SchoolAccess>();
  const add = (school: SpellSchool, entry: SchoolAccess) => {
    const current = access.get(school);
    if (!current || entry.maxRank > current.maxRank) access.set(school, entry);
  };

  if (cls.casterTrack) {
    const maxRank = maxSpellRank(casterTracks, cls.casterTrack, level);
    for (const school of cls.magicSchools)
      add(school, { via: 'class', track: cls.casterTrack, maxRank });
  }
  const grants = subclass && level >= SUBCLASS_LEVEL ? subclass.proficiencyGrants : null;
  if (grants?.schools?.length && grants.schoolTrack) {
    const maxRank = maxSpellRank(casterTracks, grants.schoolTrack, level);
    for (const school of grants.schools)
      add(school, { via: 'subclass', track: grants.schoolTrack, maxRank });
  }
  for (const tale of learner.tales ?? []) {
    const track = tale.grants?.schoolTrack;
    if (!track) continue;
    const maxRank = maxSpellRank(casterTracks, track, level);
    for (const school of tale.grants?.schools ?? []) add(school, { via: 'tale', track, maxRank });
  }
  if (cls.casterTrack) {
    const allowed = learnedSchoolCount(cls, level);
    const learned = [...new Set(learner.learnedSchools ?? [])].slice(0, allowed);
    const maxRank = Math.min(LEARNED_MAX_RANK, maxSpellRank(casterTracks, cls.casterTrack, level));
    for (const school of learned) {
      if (!access.has(school))
        access.set(school, { via: 'learned', track: cls.casterTrack, maxRank });
    }
  }
  return access;
}

/** Whether the character can learn the spell now, and why not. */
export function canLearn(spell: Spell, learner: SpellLearner): LearnCheck {
  if (learner.knownSpellIds.includes(spell.id)) return { ok: false, reason: 'Already known' };
  return levelCheck(spell, learner);
}

/**
 * Why a known spell is above what the character could learn now (after levelling down, or
 * losing a specialty or a Learned school), or null when it is within the limits. Such spells
 * stay known but can't be cast until the character levels up again.
 */
export function spellLevelProblem(spell: Spell, learner: SpellLearner): string | null {
  const check = levelCheck(spell, learner);
  return check.ok ? null : check.reason;
}

/** canLearn without the "already known" check. */
function levelCheck(spell: Spell, learner: SpellLearner): LearnCheck {
  const access = schoolAccess(learner).get(spell.school);
  if (!access) {
    return spell.levelRank <= 1
      ? { ok: true, note: 'Not your school: cast without your proficiency bonus' }
      : { ok: false, reason: "Only Novice spells in schools you aren't proficient in" };
  }
  if (spell.levelRank <= Math.max(access.maxRank, 1)) {
    return {
      ok: true,
      note: access.via === 'learned' ? 'Learned: cast without your proficiency bonus' : null,
    };
  }
  if (access.via === 'learned') {
    return { ok: false, reason: 'Learned schools allow only Novice and Apprentice spells' };
  }
  const from = learner.casterTracks.tracks[access.track][spell.levelRank - 1];
  return {
    ok: false,
    reason:
      from === null
        ? `The ${access.track} caster track never reaches ${spell.level} spells`
        : `${spell.level} ${spell.school} spells need class level ${from} (${access.track} caster track)`,
  };
}
