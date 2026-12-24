/**
 * Levels (Classes, "How classes work" > Levelling; Basic Rules, Levelling up): everything a
 * character gains from level 2 up is read from the saved level history
 * (Character.levelHistory: "2" ... "<level>" -> LevelEntry), so levelling down really
 * removes it. Levelling is decided by the DM (milestones): the app never gates it.
 *
 * - Class features come at 1, 2, 5, 7, 10, 13, 15, 18; the specialty (subclass) is chosen at
 *   3 and gives features at 3, 6, 9, 11, 14, 17, 19; the Bard picks a Tale at those levels
 *   instead. Levels 4, 8, 12, 16, 20 give an Attribute Score Improvement.
 * - Each level from 2 adds one hit die roll + Endurance mod (min 1) to max Health
 *   (max-health.ts), half Int (rounded down) + Int mod to base magicka (magicka.ts) and one hit die.
 * - Features with `choices` (classes.json) store the picks in the entry's `choices`.
 *
 * Pure: no Angular.
 */
import {
  AsiChoice,
  AttributeId,
  AttributeScoreImprovement,
  AttributeScores,
  BardTale,
  CharacterClass,
  ClassFeature,
  FeatureChoice,
  LevelEntry,
  Roll,
  Shout,
  Spell,
  SpellSchool,
  Subclass,
} from '../models';
import { ATTRIBUTE_MAX } from './final-attributes';
import { SUBCLASS_LEVEL } from './proficiencies';
import { isValidStoredRoll } from './rolls';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 20;
export const ASI_LEVELS: readonly number[] = [4, 8, 12, 16, 20];
export const TALE_LEVELS: readonly number[] = [3, 6, 9, 11, 14, 17, 19];
/** How many words of power a shouter can speak (Classes, Shout rules): 1, 2 at 9, 3 at 14. */
export const SHOUT_WORD_LEVELS: readonly number[] = [3, 9, 14];

/** Weapon skills never take expertise from a feature (as the Thief's level 1 Expertise). */
const WEAPON_SKILLS: ReadonlySet<string> = new Set([
  'long-blade',
  'blunt-weapon',
  'axe',
  'hand-to-hand',
  'spear',
  'short-blade',
  'marksman',
]);

export type LevelHistory = Readonly<Record<string, LevelEntry>>;

export function isValidLevel(level: number): boolean {
  return Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL;
}

export function isAsiLevel(level: number): boolean {
  return ASI_LEVELS.includes(level);
}

export function hasTales(cls: CharacterClass): boolean {
  return !!cls.tales?.length;
}

export function isTaleLevel(cls: CharacterClass, level: number): boolean {
  return hasTales(cls) && TALE_LEVELS.includes(level);
}

export function isSubclassLevel(cls: CharacterClass, level: number): boolean {
  return level === SUBCLASS_LEVEL && !hasTales(cls) && cls.subclasses.length > 0;
}

/** The entry of one level, or null (level 1, or a level not reached). */
export function entryAt(history: LevelHistory, level: number): LevelEntry | null {
  return history[String(level)] ?? null;
}

/** A level entry with nothing picked yet (the health roll still to be made). */
export function emptyEntry(health: Roll): LevelEntry {
  return { health, asi: null, subclassId: null, tale: null, choices: {} };
}

/** A feature the character has, where it comes from, and the level it was gained at. */
export interface GainedFeature {
  feature: ClassFeature | BardTale;
  kind: 'class' | 'subclass' | 'tale';
  /** "Mage", "Wizard", or "Tale" for tales. */
  owner: string;
  level: number;
}

/** A pick made for a feature choice. */
export interface ChoicePick {
  choice: FeatureChoice;
  feature: GainedFeature;
  values: string[];
}

/** Everything the level history adds up to, at one level. */
export interface LevelState {
  level: number;
  subclass: Subclass | null;
  tales: BardTale[];
  improvements: AttributeScoreImprovement[];
  /** Hit die values of levels 2 ... level, in order. */
  healthRolls: number[];
  /** Class, subclass and tale features up to the level, in level order. */
  features: GainedFeature[];
  picks: ChoicePick[];
  /** Expertise from feature choices, as skill ids (school skill ids for devoted schools). */
  featureExpertise: { value: string; source: string }[];
  /** Bard Learned schools, in order. */
  learnedSchools: SpellSchool[];
  /** Wizard Arcane Devotion. */
  devotedSchools: SpellSchool[];
  /** Mage School Focus: school -> bonus (+1, +2 when raised). */
  schoolFocus: Partial<Record<SpellSchool, number>>;
  /** Wizard Spell Mastery: the Apprentice and Journeyman spell ids. */
  spellMastery: string[];
  /** Shout ids from feature choices and automatic grants, in order. */
  shouts: string[];
  /** Words of power the character can speak (0 without shouts). */
  shoutWords: number;
  /** Base magicka per level from features (Arcane Devotion: 2). */
  magickaPerLevel: number;
}

/** The label used for a feature's source, e.g. "Fence's Eye (Thief)". */
export function featureSource(g: GainedFeature): string {
  return `${g.feature.name} (${g.owner})`;
}

/** The subclass picked at level 3, if the character is at level 3 or above. */
export function subclassOf(
  cls: CharacterClass,
  history: LevelHistory,
  level: number,
): Subclass | null {
  if (level < SUBCLASS_LEVEL) return null;
  const id = entryAt(history, SUBCLASS_LEVEL)?.subclassId;
  return cls.subclasses.find((s) => s.id === id) ?? null;
}

/** The features gained at exactly `level` (class, subclass when picked, the tale picked then). */
export function featuresAt(
  cls: CharacterClass,
  history: LevelHistory,
  level: number,
): GainedFeature[] {
  const subclass = subclassOf(cls, history, level);
  const taleName = entryAt(history, level)?.tale;
  const tale = cls.tales?.find((t) => t.name === taleName);
  return [
    ...cls.features
      .filter((f) => f.level === level)
      .map((feature) => ({ feature, kind: 'class' as const, owner: cls.name, level })),
    ...(subclass?.features ?? [])
      .filter((f) => f.level === level)
      .map((feature) => ({ feature, kind: 'subclass' as const, owner: subclass!.name, level })),
    ...(tale && level > 1 ? [{ feature: tale, kind: 'tale' as const, owner: 'Tale', level }] : []),
  ];
}

/** The choices a feature asks for (tales have none). */
export function choicesOf(g: GainedFeature): FeatureChoice[] {
  return g.kind === 'tale' ? [] : ((g.feature as ClassFeature).choices ?? []);
}

/** Works out what the history gives at `level`. Entries above `level` are ignored. */
export function levelState(cls: CharacterClass, history: LevelHistory, level: number): LevelState {
  const features: GainedFeature[] = [];
  const improvements: AttributeScoreImprovement[] = [];
  const healthRolls: number[] = [];
  const tales: BardTale[] = [];
  for (let l = 1; l <= level; l++) {
    features.push(...featuresAt(cls, history, l));
    const entry = entryAt(history, l);
    if (!entry) continue;
    healthRolls.push(entry.health.value);
    if (entry.asi && isAsiLevel(l)) improvements.push({ ...entry.asi, level: l });
    const tale = isTaleLevel(cls, l) ? cls.tales?.find((t) => t.name === entry.tale) : undefined;
    if (tale) tales.push(tale);
  }

  const picks: ChoicePick[] = features.flatMap((g) =>
    choicesOf(g).map((choice) => ({
      choice,
      feature: g,
      values: [...(entryAt(history, g.level)?.choices[choice.id] ?? [])],
    })),
  );

  const featureExpertise: LevelState['featureExpertise'] = [];
  const learnedSchools: SpellSchool[] = [];
  const devotedSchools: SpellSchool[] = [];
  const schoolFocus: Partial<Record<SpellSchool, number>> = {};
  const spellMastery: string[] = [];
  const shouts: string[] = [];
  for (const { choice, feature, values } of picks) {
    const source = featureSource(feature);
    switch (choice.kind) {
      case 'expertise':
        for (const v of values) featureExpertise.push({ value: v, source });
        break;
      case 'school':
        for (const v of values as SpellSchool[]) {
          if (choice.effect === 'learned') learnedSchools.push(v);
          else {
            devotedSchools.push(v);
            featureExpertise.push({ value: v.toLowerCase(), source });
          }
        }
        break;
      case 'schoolFocus':
        for (const v of values as SpellSchool[]) schoolFocus[v] = (schoolFocus[v] ?? 0) + 1;
        break;
      case 'spellMastery':
        spellMastery.push(...values);
        break;
      case 'shout':
        shouts.push(...values);
        break;
    }
  }
  for (const g of features) {
    const granted = g.kind === 'tale' ? undefined : (g.feature as ClassFeature).grantsShout;
    if (granted && !shouts.includes(granted)) shouts.push(granted);
  }
  const subclass = subclassOf(cls, history, level);
  const shoutWords = shouts.length ? SHOUT_WORD_LEVELS.filter((from) => from <= level).length : 0;
  const magickaPerLevel = features.reduce(
    (sum, g) => sum + (g.kind === 'tale' ? 0 : ((g.feature as ClassFeature).magickaPerLevel ?? 0)),
    0,
  );

  return {
    level,
    subclass,
    tales,
    improvements,
    healthRolls,
    features,
    picks,
    featureExpertise,
    learnedSchools,
    devotedSchools,
    schoolFocus,
    spellMastery,
    shouts,
    shoutWords,
    magickaPerLevel,
  };
}

// ---------------------------------------------------------------- the choices of one level

/** What a level page asks for, in order. */
export type LevelChoiceSlot =
  | { kind: 'health' }
  | { kind: 'asi' }
  | { kind: 'subclass' }
  | { kind: 'tale' }
  | { kind: 'feature'; choice: FeatureChoice; feature: GainedFeature };

/**
 * The choices needed at `level`. `history` holds the entries below it and the entry being
 * filled in (its subclass decides the level 3 specialty features).
 */
export function levelSlots(
  cls: CharacterClass,
  history: LevelHistory,
  level: number,
): LevelChoiceSlot[] {
  const slots: LevelChoiceSlot[] = [{ kind: 'health' }];
  if (isSubclassLevel(cls, level)) slots.push({ kind: 'subclass' });
  if (isTaleLevel(cls, level)) slots.push({ kind: 'tale' });
  if (isAsiLevel(level)) slots.push({ kind: 'asi' });
  for (const feature of featuresAt(cls, history, level)) {
    for (const choice of choicesOf(feature)) slots.push({ kind: 'feature', choice, feature });
  }
  return slots;
}

/** How many values a feature choice takes. */
export function choiceCount(choice: FeatureChoice): number {
  switch (choice.kind) {
    case 'expertise':
    case 'school':
    case 'shout':
      return choice.count;
    case 'schoolFocus':
      return 1;
    case 'spellMastery':
      return 2;
  }
}

/** What the options of a feature choice depend on, worked out by the caller. */
export interface ChoiceContext {
  cls: CharacterClass;
  /** Skill ids the character is proficient in at the new level (without this choice). */
  proficientSkills: ReadonlySet<string>;
  /** Skill ids with expertise already (without this choice). */
  expertiseSkills: ReadonlySet<string>;
  /** Schools the character is proficient in at the new level. */
  proficientSchools: readonly SpellSchool[];
  allSchools: readonly SpellSchool[];
  /** Learned and devoted schools picked at earlier levels. */
  learnedSchools: readonly SpellSchool[];
  devotedSchools: readonly SpellSchool[];
  /** School Focus picks at earlier levels. */
  schoolFocus: Partial<Record<SpellSchool, number>>;
  knownSpells: readonly Spell[];
  shouts: readonly Shout[];
  /** Shouts known from earlier levels (and the same level's other picks are excluded by id). */
  knownShouts: readonly string[];
  skillName: (id: string) => string;
}

export interface ChoiceOption {
  id: string;
  label: string;
  /** Spell Mastery: "Apprentice" / "Journeyman". */
  group?: string;
  /** A short extra line (a shout's words, a school focus "raise to +2"). */
  note?: string;
}

/** Shouts only learned through a feature (Call of Valor, Bend Will) can't be picked. */
function grantedShouts(cls: CharacterClass): Set<string> {
  const ids = new Set<string>();
  for (const s of cls.subclasses)
    for (const f of s.features) if (f.grantsShout) ids.add(f.grantsShout);
  return ids;
}

/** The values a feature choice can take. */
export function choiceOptions(choice: FeatureChoice, ctx: ChoiceContext): ChoiceOption[] {
  switch (choice.kind) {
    case 'expertise': {
      const ids =
        choice.options === 'proficient'
          ? [...ctx.proficientSkills].filter((id) => !WEAPON_SKILLS.has(id))
          : choice.options;
      return ids
        .filter((id) => !ctx.expertiseSkills.has(id))
        .map((id) => ({ id, label: ctx.skillName(id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    }
    case 'school': {
      const taken = new Set([...ctx.learnedSchools, ...ctx.devotedSchools]);
      return ctx.allSchools
        .filter((s) => !taken.has(s))
        .filter((s) => choice.options === 'any' || !ctx.proficientSchools.includes(s))
        .map((s) => ({ id: s, label: s }));
    }
    case 'schoolFocus':
      return ctx.cls.magicSchools.map((s) => ({
        id: s,
        label: s,
        note: ctx.schoolFocus[s] ? `Raise to +${(ctx.schoolFocus[s] ?? 0) + 1}` : undefined,
      }));
    case 'spellMastery':
      return ctx.knownSpells
        .filter((s) => ctx.devotedSchools.includes(s.school))
        .filter((s) => s.levelRank === 2 || s.levelRank === 3)
        .sort((a, b) => a.levelRank - b.levelRank || a.name.localeCompare(b.name))
        .map((s) => ({ id: s.id, label: `${s.name} (${s.school})`, group: s.level }));
    case 'shout': {
      const granted = grantedShouts(ctx.cls);
      return ctx.shouts
        .filter((s) => s.availableTo === choice.list || s.availableTo === 'Both')
        .filter((s) => !granted.has(s.id) && !ctx.knownShouts.includes(s.id))
        .map((s) => ({ id: s.id, label: s.name, note: s.words }));
    }
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Why a character of this race can't choose the specialty ("Only Nords can choose this"), or
 * null. Only for choosing: a character who already has it keeps it.
 */
export function subclassProblem(
  subclass: Pick<Subclass, 'requiresRace'>,
  raceId: string,
  races: readonly { id: string; name: string }[],
): string | null {
  const needed = subclass.requiresRace;
  if (!needed || needed === raceId) return null;
  return `Only ${races.find((r) => r.id === needed)?.name ?? needed}s can choose this`;
}

/** Why the picked values don't fit the choice, or null. */
export function choiceProblem(
  choice: FeatureChoice,
  values: readonly string[],
  options: readonly ChoiceOption[],
  featureName: string,
): string | null {
  if (choice.kind === 'spellMastery') {
    const groups = values.map((v) => options.find((o) => o.id === v)?.group);
    const has = (g: string) => groups.filter((x) => x === g).length === 1;
    if (values.length === 2 && has('Apprentice') && has('Journeyman')) return null;
    if (
      !options.some((o) => o.group === 'Apprentice') ||
      !options.some((o) => o.group === 'Journeyman')
    ) {
      return `${featureName}: you need to know an Apprentice and a Journeyman spell from your devoted schools. Learn them on the Spellbook first.`;
    }
    return `${featureName}: pick one Apprentice and one Journeyman spell`;
  }
  const count = choiceCount(choice);
  const what = choice.kind === 'expertise' ? 'skill' : choice.kind === 'shout' ? 'shout' : 'school';
  if (options.length < count && values.length < count) {
    return `${featureName}: only ${options.length} ${what}${options.length === 1 ? '' : 's'} can be picked; ask your DM`;
  }
  if (values.length !== count || new Set(values).size !== values.length) {
    return `${featureName}: pick ${plural(count, what)}`;
  }
  if (values.some((v) => !options.some((o) => o.id === v))) {
    return `${featureName}: one of the picks isn't allowed any more; pick again`;
  }
  return null;
}

// ---------------------------------------------------------------- health and ASI

/** Why a level's health roll isn't valid, or null. */
export function healthProblem(roll: Roll | null, die: CharacterClass['hitDie']): string | null {
  if (!roll) return 'Roll your hit die, type your own roll, or take the average';
  if (!isValidStoredRoll('health', roll, die)) {
    return `Your roll must be a whole number from 1 to ${die.slice(1)}`;
  }
  return null;
}

/** What an ASI adds to each attribute. */
export function asiBonus(asi: AsiChoice): Partial<Record<AttributeId, number>> {
  return asi.kind === 'single'
    ? { [asi.attribute]: 2 }
    : { [asi.attributes[0]]: 1, [asi.attributes[1]]: 1 };
}

/**
 * Why the ASI can't be taken, or null. `scores` are the normal scores before it (no damage
 * or Fortify): no score may go above 30 (Basic Rules: "Attribute scores range from 1 to 30").
 */
export function asiProblem(
  asi: AsiChoice | null,
  scores: AttributeScores,
  names: (id: AttributeId) => string,
): string | null {
  if (!asi) return 'Attribute Score Improvement: pick +2 to one attribute or +1 to two';
  if (asi.kind === 'pair' && asi.attributes[0] === asi.attributes[1]) {
    return 'Attribute Score Improvement: pick two different attributes';
  }
  for (const [id, plus] of Object.entries(asiBonus(asi)) as [AttributeId, number][]) {
    if (scores[id] + plus > ATTRIBUTE_MAX) {
      return `Attribute Score Improvement: ${names(id)} is ${scores[id]}, and scores can't go above ${ATTRIBUTE_MAX}`;
    }
  }
  return null;
}

/** "Intelligence +2" / "Strength +1, Agility +1". */
export function asiText(asi: AsiChoice, names: (id: AttributeId) => string): string {
  return Object.entries(asiBonus(asi))
    .map(([id, plus]) => `${names(id as AttributeId)} +${plus}`)
    .join(', ');
}

// ---------------------------------------------------------------- history changes

/**
 * The history after levelling up through `entries` (level -> entry, the levels above the
 * current one) and the remembered entries without those levels (they are now in the history).
 */
export function historyAfterLevelUp(
  history: LevelHistory,
  remembered: LevelHistory,
  entries: Readonly<Record<string, LevelEntry>>,
): { levelHistory: Record<string, LevelEntry>; rememberedLevels: Record<string, LevelEntry> } {
  const rememberedLevels = { ...remembered };
  for (const key of Object.keys(entries)) delete rememberedLevels[key];
  return { levelHistory: { ...history, ...entries }, rememberedLevels };
}

/**
 * The history after levelling down to `target`: entries above it move to the remembered
 * store (replacing older ones for the same level).
 */
export function historyAfterLevelDown(
  history: LevelHistory,
  remembered: LevelHistory,
  target: number,
): { levelHistory: Record<string, LevelEntry>; rememberedLevels: Record<string, LevelEntry> } {
  const levelHistory: Record<string, LevelEntry> = {};
  const rememberedLevels = { ...remembered };
  for (const [key, entry] of Object.entries(history)) {
    if (Number(key) <= target) levelHistory[key] = entry;
    else rememberedLevels[key] = entry;
  }
  return { levelHistory, rememberedLevels };
}
