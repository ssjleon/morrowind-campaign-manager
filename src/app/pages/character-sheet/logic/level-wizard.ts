/**
 * The Level dialog's logic (pure, tested without Angular): the target levels, one page per
 * level when levelling up (what it gives, the choices it needs, why Next is disabled), the
 * summary, the warning when levelling down, and the resulting write with its journal line.
 *
 * Levelling is decided by the DM (milestones), so nothing here gates it: any level 1-20 can
 * be picked at any time. Every number comes from deriveSheet() on the character as it would
 * be, so the summary and the sheet afterwards can't disagree.
 */
import {
  AsiChoice,
  AttributeId,
  AttributeScores,
  BardTale,
  Character,
  CharacterClass,
  HitDie,
  InventoryItem,
  LevelEntry,
  Roll,
  SpellSchool,
  Subclass,
  WithId,
} from '../../../models';
import { CatalogIndex } from '../../../rules/catalog';
import {
  asiBonus,
  asiProblem,
  asiText,
  ChoiceContext,
  ChoiceOption,
  choiceOptions,
  choiceProblem,
  entryAt,
  featuresAt,
  GainedFeature,
  healthProblem,
  historyAfterLevelDown,
  historyAfterLevelUp,
  isValidLevel,
  levelSlots,
  levelState,
  LevelChoiceSlot,
  LevelHistory,
  MAX_LEVEL,
  MIN_LEVEL,
  subclassProblem,
} from '../../../rules/levels';
import { attributeModifier } from '../../../rules/attribute-modifier';
import { ATTRIBUTE_MAX } from '../../../rules/final-attributes';
import { levelHealth } from '../../../rules/max-health';
import { levelMagicka } from '../../../rules/magicka';
import { effectiveAttribute } from '../../../rules/resources';
import { proficiencyBonus } from '../../../rules/proficiency';
import { averageRoll } from '../../../rules/rolls';
import { formatBonus } from '../../../rules/roll-parts';
import { schoolAccess } from '../../../rules/spell-learning';
import { settle, LogLine } from './actions';
import { baseCatalog, deriveSheet, SheetData, SheetState, SheetView } from './derive';

/** What the wizard works on. */
export interface LevelInput {
  character: Character;
  state: SheetState;
  items: readonly WithId<InventoryItem>[];
  data: SheetData;
  catalog?: CatalogIndex;
}

/** A level entry being filled in: the health roll may still be missing. */
export interface DraftEntry {
  health: Roll | null;
  asi: AsiChoice | null;
  subclassId: string | null;
  tale: string | null;
  choices: Record<string, string[]>;
}

/** What gets saved, and the journal line. */
export interface LevelChange {
  level: number;
  levelHistory: Record<string, LevelEntry>;
  rememberedLevels: Record<string, LevelEntry>;
  state: SheetState;
  log: LogLine;
}

// ---------------------------------------------------------------- the first page

/** Every level the character can go to: 1-20 without the current one. */
export function levelTargets(current: number): number[] {
  const all: number[] = [];
  for (let l = MIN_LEVEL; l <= MAX_LEVEL; l++) if (l !== current) all.push(l);
  return all;
}

/** "Level up to 8" / "Level down to 3". */
export function levelChangeLabel(from: number, to: number): string {
  return to > from ? `Level up to ${to}` : `Level down to ${to}`;
}

// ---------------------------------------------------------------- helpers

function classOf(input: LevelInput): CharacterClass {
  const cls = input.data.classes.find((c) => c.id === input.character.classId);
  if (!cls) throw new Error('Unknown class');
  return cls;
}

/** The character as it would be at `level` with `history`. */
function characterAt(character: Character, level: number, history: LevelHistory): Character {
  return { ...character, level, levelHistory: { ...history } };
}

function derive(input: LevelInput, character: Character): SheetView {
  return deriveSheet(
    character,
    input.state,
    input.items,
    input.data,
    input.catalog ?? baseCatalog(input.data),
  );
}

/** A draft as an entry; a missing health roll counts as the average (for previews only). */
function toEntry(draft: DraftEntry, die: HitDie): LevelEntry {
  return {
    health: draft.health ?? { method: 'average', value: averageRoll('health', die) },
    asi: draft.asi,
    subclassId: draft.subclassId,
    tale: draft.tale,
    choices: draft.choices,
  };
}

/** The history with the drafts of levels from+1 ... upTo added. */
function historyWith(
  input: LevelInput,
  drafts: readonly DraftEntry[],
  upTo: number,
  change?: (level: number, entry: LevelEntry) => LevelEntry,
): Record<string, LevelEntry> {
  const die = classOf(input).hitDie;
  const history: Record<string, LevelEntry> = { ...input.character.levelHistory };
  drafts.forEach((draft, i) => {
    const level = input.character.level + 1 + i;
    if (level > upTo) return;
    const entry = toEntry(draft, die);
    history[String(level)] = change ? change(level, entry) : entry;
  });
  return history;
}

const attributeName = (input: LevelInput) => (id: AttributeId) =>
  input.data.skills.attributes.find((a) => a.id === id)?.name ?? id;

const skillName = (input: LevelInput) => (id: string) =>
  input.data.skills.skills.find((s) => s.id === id)?.name ?? id;

/** A pick's display text: skill, spell, shout or school names. */
function valueLabel(input: LevelInput, id: string): string {
  return (
    input.data.skills.skills.find((s) => s.id === id)?.name ??
    input.data.spells.spells.find((s) => s.id === id)?.name ??
    input.data.shouts.find((s) => s.id === id)?.name ??
    id
  );
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

// ---------------------------------------------------------------- levelling up

/**
 * The drafts for levelling up to `to`, one per level from the current + 1: the remembered
 * picks of that level when there are any (the player can keep or change them), else empty. A
 * remembered specialty the race can't choose is left out.
 */
export function startDrafts(
  input: Pick<LevelInput, 'character' | 'data'>,
  to: number,
): DraftEntry[] {
  const { character, data } = input;
  const cls = data.classes.find((c) => c.id === character.classId);
  const allowed = (id: string | null) => {
    const subclass = cls?.subclasses.find((s) => s.id === id);
    return subclass && subclassProblem(subclass, character.raceId, data.races) ? null : id;
  };
  const drafts: DraftEntry[] = [];
  for (let level = character.level + 1; level <= to; level++) {
    const remembered = entryAt(character.rememberedLevels, level);
    drafts.push(
      remembered
        ? {
            health: { ...remembered.health },
            asi: remembered.asi ? structuredClone(remembered.asi) : null,
            subclassId: allowed(remembered.subclassId),
            tale: remembered.tale,
            choices: structuredClone(remembered.choices),
          }
        : { health: null, asi: null, subclassId: null, tale: null, choices: {} },
    );
  }
  return drafts;
}

/** Whether a draft came from the remembered store (shown as "Your earlier picks"). */
export function isRemembered(character: Character, level: number): boolean {
  return entryAt(character.rememberedLevels, level) !== null;
}

/** What a level gives without any choice. */
export interface LevelGains {
  features: GainedFeature[];
  /** The proficiency bonus when it changes at this level. */
  proficiency: { before: number; after: number } | null;
  /** "Apprentice spells: Destruction, Illusion". */
  spellLevels: string[];
  /** Shouts learned automatically (Call of Valor, Bend Will). */
  shouts: string[];
}

export interface HealthSlotView {
  die: HitDie;
  sides: number;
  endMod: number;
  average: number;
  /** Health this level adds with the current roll (roll + End mod, min 1), or null. */
  total: number | null;
  problem: string | null;
}

export interface FeatureSlotView {
  slot: Extract<LevelChoiceSlot, { kind: 'feature' }>;
  options: ChoiceOption[];
  values: string[];
  problem: string | null;
}

/**
 * What this level adds to the base magicka pool: half the Intelligence the character has at
 * this level (with this page's ASI), rounded down, + its mod, minimum 1, + what the per-level
 * class bonus grows by (Arcane Devotion, 2 × level: 6 when gained at 3, then 2 a level).
 */
export interface MagickaGainView {
  intelligence: number;
  half: number;
  intMod: number;
  /** Growth of the per-level class bonus at this level, 0 without one. */
  bonus: number;
  total: number;
}

/** How much the per-level class bonus (Arcane Devotion: 2 × level) grows at `level`. */
function magickaBonusGain(cls: CharacterClass, history: LevelHistory, level: number): number {
  const at = (l: number) => (l < 1 ? 0 : levelState(cls, history, l).magickaPerLevel * l);
  return at(level) - at(level - 1);
}

export interface LevelPage {
  level: number;
  /** 1-based position and the number of level pages. */
  step: number;
  steps: number;
  remembered: boolean;
  gains: LevelGains;
  health: HealthSlotView;
  magicka: MagickaGainView;
  /** ASI levels: the normal scores before it. */
  asi: { scores: AttributeScores; problem: string | null } | null;
  subclass: {
    options: Subclass[];
    /** Specialties this race can't choose: subclass id -> why. */
    blocked: Record<string, string>;
    title: string;
    problem: string | null;
  } | null;
  tale: { options: BardTale[]; taken: string[]; problem: string | null } | null;
  features: FeatureSlotView[];
  /** Every problem on the page, in order; Next is disabled while there are any. */
  problems: string[];
}

/** The spell levels that become learnable at `level` (compared with the level before). */
function newSpellLevels(
  input: LevelInput,
  cls: CharacterClass,
  history: LevelHistory,
  level: number,
): string[] {
  const access = (l: number) => {
    const s = levelState(cls, history, l);
    return schoolAccess({
      cls,
      subclass: s.subclass,
      level: l,
      knownSpellIds: [],
      learnedSchools: s.learnedSchools,
      tales: s.tales,
      casterTracks: input.data.casterTracks,
    });
  };
  const before = access(level - 1);
  const after = access(level);
  const byRank = new Map<number, SpellSchool[]>();
  for (const [school, a] of after) {
    const old = before.get(school)?.maxRank ?? 0;
    if (a.maxRank > old) byRank.set(a.maxRank, [...(byRank.get(a.maxRank) ?? []), school]);
  }
  return [...byRank.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rank, schools]) => {
      const name = input.data.spells.levels[rank - 1] ?? `Rank ${rank}`;
      return `${name} spells: ${schools.join(', ')}`;
    });
}

/** One level's page. `index` is the draft's position (0 = current level + 1). */
export function levelPage(
  input: LevelInput,
  drafts: readonly DraftEntry[],
  index: number,
): LevelPage {
  const cls = classOf(input);
  const level = input.character.level + 1 + index;
  const draft = drafts[index];
  // This level with its own feature choices and ASI left out: what they can pick from.
  const history = historyWith(input, drafts, level, (l, entry) =>
    l === level ? { ...entry, asi: null, choices: {} } : entry,
  );
  const view = derive(input, characterAt(input.character, level, history));
  const below = levelState(cls, history, level - 1);

  const proficiencyBefore = proficiencyBonus(level - 1);
  const proficiencyAfter = proficiencyBonus(level);
  const gainedFeatures = featuresAt(cls, history, level);
  const gains: LevelGains = {
    features: gainedFeatures,
    proficiency:
      proficiencyAfter !== proficiencyBefore
        ? { before: proficiencyBefore, after: proficiencyAfter }
        : null,
    spellLevels: newSpellLevels(input, cls, history, level),
    shouts: gainedFeatures.flatMap((g) => {
      const id =
        g.kind === 'tale' ? undefined : (g.feature as { grantsShout?: string }).grantsShout;
      const shout = input.data.shouts.find((s) => s.id === id);
      return shout ? [shout.name] : [];
    }),
  };

  const sides = Number(cls.hitDie.slice(1));
  // The Endurance mod at this level: the score with this page's ASI (an increase counts
  // from the level it's taken), with current damage and Fortify as on the sheet.
  const endurance = view.attributes.find((a) => a.id === 'endurance')!;
  const asiEndurance = draft.asi ? (asiBonus(draft.asi).endurance ?? 0) : 0;
  const endMod = attributeModifier(
    effectiveAttribute(
      Math.min(ATTRIBUTE_MAX, endurance.normal + asiEndurance),
      endurance.damage,
      endurance.fortify,
    ),
  );
  // Intelligence at this level, the same way (this page's ASI counts from this level).
  const intel = view.attributes.find((a) => a.id === 'intelligence')!;
  const asiIntelligence = draft.asi ? (asiBonus(draft.asi).intelligence ?? 0) : 0;
  const intelligence = effectiveAttribute(
    Math.min(ATTRIBUTE_MAX, intel.normal + asiIntelligence),
    intel.damage,
    intel.fortify,
  );
  const bonus = magickaBonusGain(cls, history, level);
  const magicka: MagickaGainView = {
    intelligence,
    half: Math.floor(intelligence / 2),
    intMod: attributeModifier(intelligence),
    bonus,
    total: levelMagicka(intelligence, level) + bonus,
  };
  const healthIssue = healthProblem(draft.health, cls.hitDie);
  const health: HealthSlotView = {
    die: cls.hitDie,
    sides,
    endMod,
    average: averageRoll('health', cls.hitDie),
    total: healthIssue || !draft.health ? null : levelHealth(draft.health.value, endMod),
    problem: healthIssue,
  };

  const slots = levelSlots(cls, history, level);
  const scores = Object.fromEntries(
    view.attributes.map((a) => [a.id, a.normal]),
  ) as AttributeScores;
  const asi = slots.some((s) => s.kind === 'asi')
    ? { scores, problem: asiProblem(draft.asi, scores, attributeName(input)) }
    : null;
  const blocked = Object.fromEntries(
    cls.subclasses.flatMap((s) => {
      const problem = subclassProblem(s, input.character.raceId, input.data.races);
      return problem ? [[s.id, problem]] : [];
    }),
  );
  const picked = cls.subclasses.find((s) => s.id === draft.subclassId);
  const subclass = slots.some((s) => s.kind === 'subclass')
    ? {
        options: cls.subclasses,
        blocked,
        title: cls.subclassTitle,
        problem: !picked
          ? 'Choose a specialty'
          : blocked[picked.id]
            ? `${picked.name}: ${blocked[picked.id]}`
            : null,
      }
    : null;
  const taken = below.tales.map((t) => t.name);
  const taleOptions = (cls.tales ?? []).filter((t) => t.level <= level && !taken.includes(t.name));
  const tale = slots.some((s) => s.kind === 'tale')
    ? {
        options: taleOptions,
        taken,
        problem: taleOptions.some((t) => t.name === draft.tale) ? null : 'Choose a Bardic Tale',
      }
    : null;

  const ctx: ChoiceContext = {
    cls,
    proficientSkills: view.proficiencies.skills,
    expertiseSkills: view.proficiencies.expertise,
    proficientSchools: view.proficiencies.schools,
    allSchools: input.data.spells.schools.map((s) => s.name),
    learnedSchools: view.levels.learnedSchools,
    devotedSchools: view.levels.devotedSchools,
    schoolFocus: view.levels.schoolFocus,
    knownSpells: input.state.knownSpells.flatMap((k) => {
      const spell = input.data.spells.spells.find((s) => s.id === k.spellId);
      return spell ? [spell] : [];
    }),
    shouts: input.data.shouts,
    knownShouts: view.levels.shouts,
    skillName: skillName(input),
  };
  // Spell Mastery reads the devoted schools of the same level's picks too (Arcane Devotion
  // is at 3, Spell Mastery at 17, so in practice they never share a page).
  const features: FeatureSlotView[] = slots.flatMap((slot) => {
    if (slot.kind !== 'feature') return [];
    const options = choiceOptions(slot.choice, ctx);
    const values = draft.choices[slot.choice.id] ?? [];
    return [
      {
        slot,
        options,
        values,
        problem: choiceProblem(slot.choice, values, options, slot.feature.feature.name),
      },
    ];
  });

  const problems = [
    health.problem,
    subclass?.problem ?? null,
    tale?.problem ?? null,
    asi?.problem ?? null,
    ...features.map((f) => f.problem),
  ].filter((p): p is string => p !== null);

  return {
    level,
    step: index + 1,
    steps: drafts.length,
    remembered: isRemembered(input.character, level),
    gains,
    health,
    magicka,
    asi,
    subclass,
    tale,
    features,
    problems,
  };
}

/**
 * The drafts as saved entries: only the choices the level asks for are kept (a remembered
 * level 3 may hold another specialty's picks).
 */
export function finalEntries(
  input: LevelInput,
  drafts: readonly DraftEntry[],
): Record<string, LevelEntry> {
  const cls = classOf(input);
  const entries: Record<string, LevelEntry> = {};
  drafts.forEach((draft, i) => {
    const level = input.character.level + 1 + i;
    const history = historyWith(input, drafts, level);
    const slots = levelSlots(cls, history, level);
    const ids = new Set(slots.flatMap((s) => (s.kind === 'feature' ? [s.choice.id] : [])));
    const has = (kind: LevelChoiceSlot['kind']) => slots.some((s) => s.kind === kind);
    entries[String(level)] = {
      health: toEntry(draft, cls.hitDie).health,
      asi: has('asi') ? draft.asi : null,
      subclassId: has('subclass') ? draft.subclassId : null,
      tale: has('tale') ? draft.tale : null,
      choices: Object.fromEntries(Object.entries(draft.choices).filter(([id]) => ids.has(id))),
    };
  });
  return entries;
}

/** One line of the summary: a number before and after. */
export interface SummaryRow {
  label: string;
  before: string;
  after: string;
}

export interface LevelUpSummary {
  rows: SummaryRow[];
  /** "Level 5: School Focus (Mage)". */
  features: string[];
  /** "Level 4: Attribute Score Improvement: Intelligence +2". */
  choices: string[];
  spellLevels: string[];
  /** "Level 5: base magicka +11". */
  magicka: string[];
}

function numberRows(before: SheetView, after: SheetView): SummaryRow[] {
  const rows: SummaryRow[] = [
    { label: 'Level', before: String(before.level), after: String(after.level) },
    {
      label: 'Proficiency bonus',
      before: formatBonus(before.proficiencyBonus),
      after: formatBonus(after.proficiencyBonus),
    },
    {
      label: 'Max Health',
      before: String(before.pools.health.max),
      after: String(after.pools.health.max),
    },
    {
      label: 'Max Magicka',
      before: String(before.pools.magicka.max),
      after: String(after.pools.magicka.max),
    },
    {
      label: 'Max Fatigue',
      before: String(before.pools.fatigue.max),
      after: String(after.pools.fatigue.max),
    },
    { label: 'AC', before: String(before.ac.total), after: String(after.ac.total) },
    { label: 'Hit dice', before: String(before.hitDice.total), after: String(after.hitDice.total) },
  ];
  for (const a of after.attributes) {
    const b = before.attributes.find((x) => x.id === a.id);
    if (b && b.normal !== a.normal) {
      rows.push({ label: a.name, before: String(b.normal), after: String(a.normal) });
    }
  }
  return rows;
}

/** The texts of one level's picks. */
function pickTexts(input: LevelInput, level: number, history: LevelHistory): string[] {
  const cls = classOf(input);
  const entry = entryAt(history, level);
  if (!entry) return [];
  const texts: string[] = [];
  const sub = cls.subclasses.find((s) => s.id === entry.subclassId);
  if (sub && level === 3) texts.push(`Specialty: ${sub.name}`);
  if (entry.tale) texts.push(`Tale: ${entry.tale}`);
  if (entry.asi)
    texts.push(`Attribute Score Improvement: ${asiText(entry.asi, attributeName(input))}`);
  for (const slot of levelSlots(cls, history, level)) {
    if (slot.kind !== 'feature') continue;
    const values = entry.choices[slot.choice.id] ?? [];
    if (values.length) {
      texts.push(
        `${slot.feature.feature.name}: ${values.map((v) => valueLabel(input, v)).join(', ')}`,
      );
    }
  }
  return texts;
}

/** The summary page: before -> after, new features, choices and spell levels. */
export function levelUpSummary(input: LevelInput, drafts: readonly DraftEntry[]): LevelUpSummary {
  const cls = classOf(input);
  const from = input.character.level;
  const to = from + drafts.length;
  const history = historyWith(input, drafts, to);
  const before = derive(input, input.character);
  const after = derive(input, characterAt(input.character, to, history));
  const features: string[] = [];
  const choices: string[] = [];
  const spellLevels: string[] = [];
  const magicka: string[] = [];
  for (let level = from + 1; level <= to; level++) {
    const gain = (after.magickaByLevel[level - 1] ?? 0) + magickaBonusGain(cls, history, level);
    magicka.push(`Level ${level}: base magicka +${gain}`);
    for (const g of featuresAt(cls, history, level)) {
      features.push(`Level ${level}: ${g.feature.name} (${g.owner})`);
    }
    for (const text of pickTexts(input, level, history)) choices.push(`Level ${level}: ${text}`);
    for (const text of newSpellLevels(input, cls, history, level)) {
      spellLevels.push(`Level ${level}: ${text}`);
    }
  }
  return { rows: numberRows(before, after), features, choices, spellLevels, magicka };
}

/** Current resources after a level change: maximums that rose raise the current values. */
function resourcesAfter(
  input: LevelInput,
  before: SheetView,
  after: SheetView,
  level: number,
): SheetState['resources'] {
  const resources = input.state.resources;
  if (!resources) return null; // full stays full
  const raise = (now: number, pool: 'health' | 'magicka') =>
    Math.max(
      0,
      Math.min(
        after.pools[pool].max,
        now + Math.max(0, after.pools[pool].max - before.pools[pool].max),
      ),
    );
  return {
    health: raise(resources.health, 'health'),
    magicka: raise(resources.magicka, 'magicka'),
    fatigue: Math.min(resources.fatigue, after.pools.fatigue.max),
    hitDiceSpent: Math.min(resources.hitDiceSpent, level),
  };
}

/** Levelling up through every draft: the write and the journal line, or the first problem. */
export function levelUpResult(
  input: LevelInput,
  drafts: readonly DraftEntry[],
): LevelChange | { problem: string } {
  if (!drafts.length) return { problem: 'Pick a higher level' };
  for (let i = 0; i < drafts.length; i++) {
    const page = levelPage(input, drafts, i);
    if (page.problems.length) return { problem: `Level ${page.level}: ${page.problems[0]}` };
  }
  const from = input.character.level;
  const to = from + drafts.length;
  const entries = finalEntries(input, drafts);
  const { levelHistory, rememberedLevels } = historyAfterLevelUp(
    input.character.levelHistory,
    input.character.rememberedLevels,
    entries,
  );
  const before = derive(input, input.character);
  const afterCharacter = characterAt(input.character, to, levelHistory);
  const after = derive(input, afterCharacter);
  const state = settle(
    { ...input.state, resources: resourcesAfter(input, before, after, to) },
    after,
  );

  const healthGain = after.pools.health.baseMax - before.pools.health.baseMax;
  const asis = Object.values(entries).flatMap((e) =>
    e.asi ? [asiText(e.asi, attributeName(input))] : [],
  );
  const subclass = Object.values(entries).find((e) => e.subclassId)?.subclassId;
  const subclassName = classOf(input).subclasses.find((s) => s.id === subclass)?.name;
  const parts = [
    `Health +${healthGain}`,
    ...(asis.length ? [`ASI: ${asis.join('; ')}`] : []),
    ...(subclassName ? [`Specialty: ${subclassName}`] : []),
  ];
  const detail = Object.keys(entries)
    .map(Number)
    .sort((a, b) => a - b)
    .map((level) => {
      const e = entries[String(level)];
      const hp = after.healthByLevel[level - 1] ?? 0;
      const picks = pickTexts(input, level, levelHistory);
      return [
        `Level ${level}: hit die ${e.health.value} (${e.health.method}) → Health +${hp}`,
        ...picks,
      ].join(', ');
    })
    .join('; ');
  return {
    level: to,
    levelHistory,
    rememberedLevels,
    state,
    log: {
      kind: 'level',
      text: clip(`${input.character.name} reached level ${to} (${parts.join(', ')})`, 300),
      detail: clip(detail, 500),
      flag: null,
    },
  };
}

// ---------------------------------------------------------------- levelling down

/** What one removed level took with it. */
export interface LostLevel {
  level: number;
  /** "Spell Mastery (Wizard)". */
  features: string[];
  /** "Specialty: Wizard", "Attribute Score Improvement: Intelligence +2", "Fence's Eye: Lore, Sneak". */
  choices: string[];
  /** Health the level added (its roll + End mod, min 1). */
  health: number;
  /** Base magicka the level added (half Int + Int mod, min 1, + Arcane Devotion's growth). */
  magicka: number;
}

export interface LevelDownPlan {
  from: number;
  to: number;
  /** Highest level first. */
  levels: LostLevel[];
  rows: SummaryRow[];
  /** Known spells that will be marked "Too high for your level". */
  spellsTooHigh: string[];
}

export const SPELLS_STAY_NOTE =
  "Spells above your new limit stay known but can't be cast until you level up again.";

/** The warning page: exactly what levelling down to `to` removes, level by level. */
export function levelDownPlan(input: LevelInput, to: number): LevelDownPlan {
  const cls = classOf(input);
  const from = input.character.level;
  const history = input.character.levelHistory;
  const before = derive(input, input.character);
  const { levelHistory } = historyAfterLevelDown(history, input.character.rememberedLevels, to);
  const after = derive(input, characterAt(input.character, to, levelHistory));
  const levels: LostLevel[] = [];
  for (let level = from; level > to; level--) {
    const entry = entryAt(history, level);
    levels.push({
      level,
      features: featuresAt(cls, history, level).map((g) => `${g.feature.name} (${g.owner})`),
      choices: pickTexts(input, level, history),
      health: entry ? (before.healthByLevel[level - 1] ?? 0) : 0,
      magicka: (before.magickaByLevel[level - 1] ?? 0) + magickaBonusGain(cls, history, level),
    });
  }
  const spellsTooHigh = after.spells
    .filter((s) => s.tooHigh && !before.spells.find((b) => b.spell.id === s.spell.id)?.tooHigh)
    .map((s) => s.spell.name);
  return { from, to, levels, rows: numberRows(before, after), spellsTooHigh };
}

/** Levelling down to `to`: the write and the journal line. */
export function levelDownResult(input: LevelInput, to: number): LevelChange | { problem: string } {
  const from = input.character.level;
  if (!isValidLevel(to) || to >= from) return { problem: 'Pick a lower level' };
  const plan = levelDownPlan(input, to);
  const { levelHistory, rememberedLevels } = historyAfterLevelDown(
    input.character.levelHistory,
    input.character.rememberedLevels,
    to,
  );
  const before = derive(input, input.character);
  const after = derive(input, characterAt(input.character, to, levelHistory));
  const resources = input.state.resources
    ? { ...input.state.resources, hitDiceSpent: Math.min(input.state.resources.hitDiceSpent, to) }
    : null;
  const state = settle({ ...input.state, resources }, after);

  const lost = plan.levels.flatMap((l) => [
    ...l.choices
      .filter((c) => c.startsWith('Specialty:') || c.startsWith('Tale:'))
      .map((c) => c.split(': ')[1]),
    ...l.features.map((f) => f.replace(/ \([^)]*\)$/, '')),
  ]);
  const lostText = lost.length
    ? lost.join(', ')
    : `${from - to} hit ${from - to === 1 ? 'die' : 'dice'}`;
  const detail = [
    `Max Health ${before.pools.health.max} → ${after.pools.health.max}`,
    `Max Magicka ${before.pools.magicka.max} → ${after.pools.magicka.max}`,
    `Hit dice ${from} → ${to}`,
    ...plan.levels.flatMap((l) => l.choices.map((c) => `Lost from level ${l.level}: ${c}`)),
  ].join('; ');
  return {
    level: to,
    levelHistory,
    rememberedLevels,
    state,
    log: {
      kind: 'level',
      text: clip(`${input.character.name} went down to level ${to} (lost: ${lostText})`, 300),
      detail: clip(detail, 500),
      flag: null,
    },
  };
}
