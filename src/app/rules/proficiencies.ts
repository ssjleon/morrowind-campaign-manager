/**
 * Everything a character is proficient in: the class, plus the subclass's grants from
 * level 3 (when the subclass is picked), plus the Bard's tales' grants, plus expertise picked
 * by level features (Fence's Eye, Learned, Arcane Devotion... from the level history), plus
 * Block from the race (Basic Rules, Block: "Your race may grant you proficiency in Block even
 * if your class does not": a racial Block bonus). Pure.
 */
import {
  ArmorType,
  AttributeId,
  BardTale,
  ProficiencyGrants,
  CharacterClass,
  Modifier,
  SpellSchool,
  Subclass,
  WeaponProficiency,
} from '../models';

/** Subclasses are picked at level 3; their grants count from then on. */
export const SUBCLASS_LEVEL = 3;

export interface Proficiencies {
  /** Armor types the character can wear (no armor is always allowed). */
  armor: ArmorType[];
  /** Block: shields of a type in `armor`. */
  block: boolean;
  weapons: WeaponProficiency[];
  schools: SpellSchool[];
  /**
   * Skill ids: the class's skills, plus the weapon, armor and magic skills it is proficient
   * in (Basic Rules: "Your class lists which armor skills it is proficient in"), for checks.
   */
  skills: ReadonlySet<string>;
  /** Skill ids with expertise (doubled proficiency). */
  expertise: ReadonlySet<string>;
  saves: AttributeId[];
  /** Argonians and Khajiit: no boots, shoes or closed helmets, whatever the class. */
  beast: boolean;
}

export interface ProficiencyInput {
  cls: CharacterClass;
  subclass: Subclass | null;
  level: number;
  /** Skill ids picked from the class's "plus N of" list. */
  chosenSkills: readonly string[];
  /** Skill ids picked for expertise (Thief at level 1). */
  expertiseSkills: readonly string[];
  /** Race and birthsign modifiers: a racial Block bonus gives Block. */
  modifiers: readonly Modifier[];
  /** For the source labels ("Orc (race)"); "Race" when missing. */
  raceName?: string;
  /** Race.beast. */
  beast?: boolean;
  /** Bard tales picked up to the level (LevelState.tales); their `grants` count. */
  tales?: readonly BardTale[];
  /**
   * Expertise picked by level features (skill ids, school skill ids for Arcane Devotion),
   * with the label, e.g. "Fence's Eye (Thief)" (LevelState.featureExpertise).
   */
  featureExpertise?: readonly { value: string; source: string }[];
  /** Saving throws from class features (Thief Slippery Mind: Willpower), with the label. */
  featureSaves?: readonly { value: AttributeId; source: string }[];
}

/** "Blunt Weapon" → "blunt-weapon", "Hand-to-hand" → "hand-to-hand" (skills.json ids). */
export function skillId(name: string): string {
  return name.toLowerCase().replace(/ /g, '-');
}

/** One proficiency and where it comes from ("Warrior (class)", "Orc (race)"...). */
export interface Sourced<T> {
  value: T;
  sources: string[];
}

/** Every proficiency with its sources; proficiencies() is built from this. */
export interface ProficiencySources {
  armor: Sourced<ArmorType>[];
  /** null when not proficient. */
  block: Sourced<true> | null;
  unarmored: Sourced<true> | null;
  weapons: Sourced<WeaponProficiency>[];
  schools: Sourced<SpellSchool>[];
  /** Skill ids, as in Proficiencies.skills. */
  skills: Sourced<string>[];
  expertise: Sourced<string>[];
  saves: Sourced<AttributeId>[];
}

/** Collects values with their sources, in first-seen order; equal keys share one entry. */
class Collector<T> {
  private readonly entries = new Map<string, Sourced<T>>();
  constructor(private readonly key: (value: T) => string = String) {}

  add(values: readonly T[], source: string): this {
    for (const value of values) {
      const k = this.key(value);
      const entry = this.entries.get(k);
      if (!entry) this.entries.set(k, { value, sources: [source] });
      else if (!entry.sources.includes(source)) entry.sources.push(source);
    }
    return this;
  }

  addFrom(entries: readonly Sourced<T>[]): this {
    for (const e of entries) for (const s of e.sources) this.add([e.value], s);
    return this;
  }

  list(): Sourced<T>[] {
    return [...this.entries.values()];
  }
}

function flag(sources: string[]): Sourced<true> | null {
  return sources.length ? { value: true, sources } : null;
}

export function proficiencySources(input: ProficiencyInput): ProficiencySources {
  const { cls, level, subclass } = input;
  const classSource = `${cls.name} (class)`;
  // Every source of extra grants: the subclass from level 3, then each tale.
  const extra: { grants: ProficiencyGrants; source: string }[] = [
    ...(subclass && level >= SUBCLASS_LEVEL
      ? [{ grants: subclass.proficiencyGrants, source: `${subclass.name} (subclass)` }]
      : []),
    ...(input.tales ?? [])
      .filter((t) => t.grants)
      .map((t) => ({ grants: t.grants!, source: `${t.name} (tale)` })),
  ];
  const fromGrants = <T>(
    collector: Collector<T>,
    pick: (g: ProficiencyGrants) => T[] | undefined,
  ) => {
    for (const e of extra) collector.add(pick(e.grants) ?? [], e.source);
    return collector;
  };
  const grantSources = (pick: (g: ProficiencyGrants) => boolean | undefined) =>
    extra.filter((e) => pick(e.grants)).map((e) => e.source);
  const raceSource = `${input.raceName ?? 'Race'} (race)`;
  const racialBlock = input.modifiers.some(
    (m) => m.type === 'skill' && m.skill === 'Block' && m.value > 0,
  );

  const armor = fromGrants(
    new Collector<ArmorType>().add(cls.armorProficiencies.types, classSource),
    (g) => g.armor,
  ).list();
  const block = flag([
    ...(cls.armorProficiencies.block ? [classSource] : []),
    ...grantSources((g) => g.block),
    ...(racialBlock ? [raceSource] : []),
  ]);
  const unarmored = flag([
    ...(cls.armorProficiencies.unarmored ? [classSource] : []),
    ...grantSources((g) => g.unarmored),
  ]);
  const weapons = fromGrants(
    new Collector<WeaponProficiency>((w) => `${w.skill}|${w.only ?? ''}`).add(
      cls.weaponProficiencies,
      classSource,
    ),
    (g) => g.weapons,
  ).list();
  const schools = fromGrants(
    new Collector<SpellSchool>().add(cls.magicSchools, classSource),
    (g) => g.schools,
  ).list();

  const skills = fromGrants(
    new Collector<string>()
      .add(cls.skillProficiencies.fixed, classSource)
      .add(input.chosenSkills, `${cls.name} (class, chosen)`),
    (g) => g.skills,
  );
  for (const w of weapons) skills.addFrom([{ value: skillId(w.value.skill), sources: w.sources }]);
  for (const a of armor)
    skills.addFrom([{ value: `${skillId(a.value)}-armor`, sources: a.sources }]);
  if (unarmored) skills.addFrom([{ value: 'unarmored', sources: unarmored.sources }]);
  if (block) skills.addFrom([{ value: 'block', sources: block.sources }]);
  for (const sc of schools) skills.addFrom([{ value: skillId(sc.value), sources: sc.sources }]);

  const expertise = fromGrants(
    new Collector<string>().add(input.expertiseSkills, `${cls.name} (Expertise)`),
    (g) => g.expertise,
  );
  for (const e of input.featureExpertise ?? []) expertise.add([e.value], e.source);
  const saveCollector = fromGrants(
    new Collector<AttributeId>().add(cls.savingThrows, classSource),
    (g) => g.saves,
  );
  for (const s of input.featureSaves ?? []) saveCollector.add([s.value], s.source);
  const saves = saveCollector.list();

  return {
    armor,
    block,
    unarmored,
    weapons,
    schools,
    skills: skills.list(),
    expertise: expertise.list(),
    saves,
  };
}

/** What the character is proficient in, without the sources (see proficiencySources). */
export function proficiencies(input: ProficiencyInput): Proficiencies {
  const p = proficiencySources(input);
  const values = <T>(list: readonly Sourced<T>[]) => list.map((e) => e.value);
  return {
    armor: values(p.armor),
    block: p.block !== null,
    weapons: values(p.weapons),
    schools: values(p.schools),
    beast: input.beast ?? false,
    skills: new Set(values(p.skills)),
    expertise: new Set(values(p.expertise)),
    saves: values(p.saves),
  };
}
