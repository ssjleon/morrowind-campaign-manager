/**
 * Alchemy (Armory, "Alchemy"): which ingredient effects a character knows, which effects a
 * brew gets, the Alchemy check's quality, the apparatus, and the strength and duration of
 * each effect from the potion tables. Pure functions; the tables come from items.json.
 */
import { BrewedEffectRow, BrewedPotion, ItemsData, PotionEffect, PotionQuality } from '../models';
import { fold } from './fold';

export const QUALITIES: readonly PotionQuality[] = [
  'Bargain',
  'Cheap',
  'Standard',
  'Quality',
  'Exclusive',
];

/** Duration by quality (Armory, "Using potions"): rounds, or minutes out of combat. */
export const QUALITY_ROUNDS: Record<PotionQuality, number> = {
  Bargain: 1,
  Cheap: 2,
  Standard: 5,
  Quality: 7,
  Exclusive: 10,
};

/** With a Retort, an Exclusive potion's helpful effects last 12 rounds (Apparatus). */
export const RETORT_EXCLUSIVE_ROUNDS = 12;

export const BREW_TIME_NOTE = "Brewing takes 10 minutes and can't be done in combat.";

export const MIN_INGREDIENTS = 2;
export const MAX_INGREDIENTS = 4;

// ---------------------------------------------------------------- knowing an ingredient

/** ingredient id -> indices (0-3) of the effects learned by eating or brewing. */
export type LearnedEffects = Record<string, number[]>;

/**
 * How many of an ingredient's effects the character's training shows: anyone the first,
 * proficient in Alchemy the first two (levels 1-8), three (9-12) or all four (13+).
 */
export function trainingKnownCount(proficient: boolean, level: number): number {
  if (!proficient) return 1;
  if (level >= 13) return 4;
  if (level >= 9) return 3;
  return 2;
}

/** One of an ingredient's effects as the character sees it: the name, or null ("???"). */
export interface KnownEffect {
  index: number;
  name: string | null;
}

/** The ingredient's effects in order: known by training or learned, the rest null. */
export function knownEffects(
  ingredientId: string,
  effects: readonly string[],
  knownCount: number,
  learned: LearnedEffects,
): KnownEffect[] {
  const extra = new Set(learned[ingredientId] ?? []);
  return effects.map((name, index) => ({
    index,
    name: index < knownCount || extra.has(index) ? name : null,
  }));
}

/** "1. Levitate  2. ???  3. ???  4. ???" (for logs and screen readers). */
export function knownEffectsText(known: readonly KnownEffect[]): string {
  return known.map((k) => `${k.index + 1}. ${k.name ?? '???'}`).join('  ');
}

// ---------------------------------------------------------------- searching by effect

/** The effect names the character knows (never the hidden "???" ones). */
export function knownEffectNames(known: readonly KnownEffect[]): string[] {
  return known.flatMap((k) => (k.name ? [k.name] : []));
}

/** Suggestions for the effect search: every known effect name, once, sorted. */
export function effectSuggestions(knownLists: readonly (readonly KnownEffect[])[]): string[] {
  return [...new Set(knownLists.flatMap(knownEffectNames))].sort((a, b) => a.localeCompare(b));
}

/**
 * Whether an ingredient has a known effect matching the search ("restore health",
 * "restore", accents ignored: every word must be in one effect's name). An empty search
 * matches everything. Hidden effects never match, so a search can't reveal a "???".
 */
export function hasKnownEffect(known: readonly KnownEffect[], query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  return knownEffectNames(known).some((name) => {
    const text = fold(name);
    return words.every((w) => text.includes(w));
  });
}

/** Adds indices to an ingredient's learned list (sorted, no repeats). */
function withLearned(learned: LearnedEffects, id: string, indices: number[]): LearnedEffects {
  if (!indices.length) return learned;
  const all = [...new Set([...(learned[id] ?? []), ...indices])].sort((a, b) => a - b);
  if (all.length === (learned[id] ?? []).length) return learned;
  return { ...learned, [id]: all };
}

/** Eating an ingredient teaches its first effect. */
export function learnByEating(learned: LearnedEffects, ingredientId: string): LearnedEffects {
  return withLearned(learned, ingredientId, [0]);
}

/** A brew teaches every effect in the potion, for every ingredient in it that has it. */
export function learnAfterBrew(
  learned: LearnedEffects,
  ingredients: readonly IngredientInput[],
  potionEffects: readonly string[],
): LearnedEffects {
  const inPotion = new Set(potionEffects);
  return ingredients.reduce(
    (acc, ing) =>
      withLearned(
        acc,
        ing.id,
        ing.effects.flatMap((e, i) => (inPotion.has(e) ? [i] : [])),
      ),
    learned,
  );
}

// ---------------------------------------------------------------- harmful effects

const HARMFUL = new Set(['Burden', 'Paralyze', 'Silence', 'Poison', 'Vampirism']);

/** Harmful effects: Burden, Paralyze, Silence, Poison, Vampirism, Drain, Damage, Weakness. */
export function isHarmful(effect: string): boolean {
  return HARMFUL.has(effect) || /^(Drain|Damage|Weakness to) /.test(effect);
}

/** Effects that work at once (no duration): Restore, Cure, Dispel, Poison, Damage. */
export function isInstant(effect: string): boolean {
  return /^(Restore|Cure|Damage) /.test(effect) || effect === 'Dispel' || effect === 'Poison';
}

// ---------------------------------------------------------------- the tables

interface Cell {
  strength: string;
  durationRounds: number;
}

/** The potion tables of items.json, by effect, plus the brewed-only table. */
export interface PotionTable {
  /** Potions by quality: effect name -> the qualities that exist. */
  rows: ReadonlyMap<string, Partial<Record<PotionQuality, Cell>>>;
  /** Single-strength potions (cures, detects...): effect name -> description. */
  single: ReadonlyMap<string, string>;
  brewed: ReadonlyMap<string, BrewedEffectRow>;
}

export function potionTable(items: Pick<ItemsData, 'items' | 'brewedEffects'>): PotionTable {
  const rows = new Map<string, Partial<Record<PotionQuality, Cell>>>();
  const single = new Map<string, string>();
  for (const item of items.items) {
    if (item.category !== 'potion' && item.category !== 'poison') continue;
    if (!item.effect) continue;
    if (item.quality && item.strength !== undefined && item.durationRounds !== undefined) {
      const row = rows.get(item.effect) ?? {};
      row[item.quality] = { strength: item.strength, durationRounds: item.durationRounds };
      rows.set(item.effect, row);
    } else {
      single.set(item.effect, item.description);
    }
  }
  return {
    rows,
    single,
    brewed: new Map((items.brewedEffects ?? []).map((r) => [r.effect, r])),
  };
}

/** Where an ingredient effect's strength comes from. */
export type EffectSource =
  | { kind: 'table'; row: string }
  | { kind: 'brewed'; row: string }
  | { kind: 'single'; row: string }
  | { kind: 'vampirism' };

/** Ingredient effect names that the potion tables call something else. */
const ALIASES: Record<string, string> = {
  'Resist Common Disease': 'Disease Resistance',
  Reflect: 'Reflection',
  Levitate: 'Rising Force (Levitate)',
  'Detect Animal': 'Detect Creatures',
  'Detect Enchantment': 'Detect Enchantments',
};

const ATTRIBUTE_NAMES = 'Strength|Intelligence|Willpower|Agility|Speed|Endurance|Personality|Luck';

/** The brewed-only rows (Armory, "Effects not in the potion tables"). */
function brewedRow(effect: string): string | null {
  if (effect === 'Poison') return 'Poison, Damage Health';
  if (effect === 'Drain Fatigue' || effect === 'Damage Fatigue') return 'Drain or Damage Fatigue';
  if (new RegExp(`^Drain (${ATTRIBUTE_NAMES})$`).test(effect)) return 'Drain an attribute';
  if (
    [
      'Drain Health',
      'Drain Magicka',
      'Damage Intelligence',
      'Weakness to Poison',
      'Fortify Attack',
    ].includes(effect)
  ) {
    return effect;
  }
  return null;
}

/**
 * The table row an ingredient effect uses: Restore Speed is a Restore potion, Detect Animal
 * is Detect Creatures, Drain Strength the brewed-only "Drain an attribute", and so on.
 * null when nothing fits (a spec checks every ingredient effect maps to something).
 */
export function effectSource(effect: string, table: PotionTable): EffectSource | null {
  if (effect === 'Vampirism') return { kind: 'vampirism' };
  const brewed = brewedRow(effect);
  // Fortify Attack potions exist only at Exclusive: the brewed table has every quality.
  if (brewed && table.brewed.has(brewed)) return { kind: 'brewed', row: brewed };
  const name = ALIASES[effect] ?? effect;
  if (table.rows.has(name)) return { kind: 'table', row: name };
  if (table.single.has(name)) return { kind: 'single', row: name };
  return null;
}

/**
 * The cell of a potion row at a quality. A quality that doesn't exist (Swift Swim and
 * Feather have no Standard potion) uses the next weaker one that does (our decision), or
 * the next stronger when there is none weaker.
 */
function cellAt(
  row: Partial<Record<PotionQuality, Cell>>,
  quality: PotionQuality,
): { cell: Cell; exact: boolean } | null {
  const at = QUALITIES.indexOf(quality);
  if (row[quality]) return { cell: row[quality]!, exact: true };
  for (let i = at - 1; i >= 0; i--) {
    const cell = row[QUALITIES[i]];
    if (cell) return { cell, exact: false };
  }
  for (let i = at + 1; i < QUALITIES.length; i++) {
    const cell = row[QUALITIES[i]];
    if (cell) return { cell, exact: false };
  }
  return null;
}

/**
 * An effect's strength and duration at a quality. Effects with a single strength (Cure,
 * Detect, Telekinesis, Water Breathing...) work as the Standard potion with the quality's
 * duration; Restore, Cure, Poison and Damage work at once (duration null). null when the
 * effect isn't in any table.
 */
export function effectStrength(
  effect: string,
  quality: PotionQuality,
  table: PotionTable,
): { strength: string | null; durationRounds: number | null } | null {
  const source = effectSource(effect, table);
  if (!source) return null;
  const duration = isInstant(effect) ? null : QUALITY_ROUNDS[quality];
  switch (source.kind) {
    case 'vampirism':
      return { strength: null, durationRounds: null };
    case 'single':
      return { strength: null, durationRounds: duration };
    case 'brewed':
      return {
        strength: table.brewed.get(source.row)!.strengths[quality],
        durationRounds: duration,
      };
    case 'table': {
      const found = cellAt(table.rows.get(source.row)!, quality);
      if (!found) return null;
      // An exact cell keeps the book's own duration (the Exclusive Frost Shield lasts 5).
      const rounds = found.exact ? found.cell.durationRounds : QUALITY_ROUNDS[quality];
      return { strength: found.cell.strength, durationRounds: duration === null ? null : rounds };
    }
  }
}

/** The description of the table row an effect uses (for the dialog and the Armory). */
export function effectDescription(effect: string, table: PotionTable): string | null {
  const source = effectSource(effect, table);
  if (!source || source.kind === 'vampirism') {
    return source
      ? 'Whoever drinks it catches Porphyric Hemophilia (see Vampires in the Bestiary).'
      : null;
  }
  if (source.kind === 'brewed') return table.brewed.get(source.row)!.description;
  if (source.kind === 'single') return table.single.get(source.row) ?? null;
  return null;
}

// ---------------------------------------------------------------- brewing

/** An ingredient in a brew: its id and its real effects, in order. */
export interface IngredientInput {
  id: string;
  effects: readonly string[];
}

/**
 * Every effect that at least two different ingredients share, in the order they first
 * appear (an ingredient listing an effect twice counts once).
 */
export function sharedEffects(ingredients: readonly IngredientInput[]): string[] {
  const count = new Map<string, number>();
  for (const ing of ingredients) {
    for (const e of new Set(ing.effects)) count.set(e, (count.get(e) ?? 0) + 1);
  }
  return [...count.entries()].filter(([, n]) => n >= 2).map(([e]) => e);
}

/** The effects the character can already see will combine (known on at least two). */
export function visibleSharedEffects(known: readonly (readonly KnownEffect[])[]): string[] {
  return sharedEffects(
    known.map((k, i) => ({ id: String(i), effects: k.flatMap((e) => (e.name ? [e.name] : [])) })),
  );
}

/** The highest quality a character not proficient in Alchemy can brew. */
export const UNTRAINED_MAX: PotionQuality = 'Cheap';

/**
 * The Alchemy check's result: 9 or less fails (null); 10-13 Bargain, 14-17 Cheap, 18-21
 * Standard, 22-25 Quality, 26+ Exclusive. Not proficient: Cheap at best.
 */
export function brewQuality(total: number, proficient: boolean): PotionQuality | null {
  if (total <= 9) return null;
  const rolled = QUALITIES[Math.min(4, Math.floor((total - 10) / 4))];
  if (proficient) return rolled;
  return QUALITIES.indexOf(rolled) > QUALITIES.indexOf(UNTRAINED_MAX) ? UNTRAINED_MAX : rolled;
}

// ---------------------------------------------------------------- apparatus

export type ApparatusKind = 'mortar' | 'calcinator' | 'alembic' | 'retort';

export const APPARATUS_KINDS: readonly ApparatusKind[] = [
  'mortar',
  'calcinator',
  'alembic',
  'retort',
];

export const APPARATUS_NAME: Record<ApparatusKind, string> = {
  mortar: 'Mortar and Pestle',
  calcinator: 'Calcinator',
  alembic: 'Alembic',
  retort: 'Retort',
};

export const APPARATUS_GRADES: readonly string[] = ['Apprentice', 'Journeyman', 'Master', 'Grandmaster'];

export interface Apparatus {
  kind: ApparatusKind;
  grade: string;
  /** 1 Apprentice ... 4 Grandmaster. */
  rank: number;
  /** Mortar and Pestle: +0 ... +3 to the check; Calcinator: +1 ... +4 to amounts. */
  bonus: number;
}

/** The apparatus an item is (by its name and grade), or null. */
export function apparatusOf(name: string, grade: string | null): Apparatus | null {
  const kind = APPARATUS_KINDS.find((k) => name.includes(APPARATUS_NAME[k]));
  return kind ? apparatusFor(kind, grade) : null;
}

/** An apparatus of a kind and grade (its bonus follows the grade), or null. */
export function apparatusFor(kind: ApparatusKind, grade: string | null): Apparatus | null {
  const rank = APPARATUS_GRADES.indexOf(grade ?? '') + 1;
  if (rank < 1) return null;
  const bonus = kind === 'mortar' ? rank - 1 : kind === 'calcinator' ? rank : 0;
  return { kind, grade: grade!, rank, bonus };
}

export type ApparatusSet = Partial<Record<ApparatusKind, Apparatus>>;

/** The best grade owned of each apparatus. */
export function bestApparatus(owned: readonly (Apparatus | null)[]): ApparatusSet {
  const best: ApparatusSet = {};
  for (const a of owned) {
    if (a && (!best[a.kind] || a.rank > best[a.kind]!.rank)) best[a.kind] = a;
  }
  return best;
}

/** What an apparatus does to a brew, for the dialog. */
export function apparatusText(a: Apparatus): string {
  switch (a.kind) {
    case 'mortar':
      return `+${a.bonus} to the Alchemy check`;
    case 'calcinator':
      return `+${a.bonus} to every amount of Health, magicka, fatigue or damage`;
    case 'alembic':
      return 'Harmful side effects come out one quality weaker (a Bargain one disappears); no effect on a poison';
    case 'retort':
      return 'Helpful effects last as long as the next quality up';
  }
}

/** Effects whose amount is Health, magicka, fatigue or damage (the Calcinator adds to them). */
const AMOUNT_EFFECTS = new Set([
  'Restore Health',
  'Restore Magicka',
  'Restore Fatigue',
  'Fortify Health',
  'Fortify Magicka',
  'Fortify Fatigue',
  'Poison',
  'Drain Health',
  'Drain Fatigue',
  'Damage Fatigue',
  'Drain Magicka',
]);

/** Adds the Calcinator's bonus to an amount: "3d6" -> "3d6 + 2", "+10" -> "+12", "5" -> "7". */
export function addToAmount(strength: string, bonus: number): string {
  const fixed = /^([+-]?)(\d+)$/.exec(strength);
  if (fixed) return `${fixed[1]}${Number(fixed[2]) + bonus}`;
  const dice = /^(\d+d\d+)(?: \+ (\d+))?$/.exec(strength);
  if (dice) return `${dice[1]} + ${Number(dice[2] ?? 0) + bonus}`;
  return strength; // "all of it"
}

function weaker(q: PotionQuality): PotionQuality | null {
  const i = QUALITIES.indexOf(q);
  return i > 0 ? QUALITIES[i - 1] : null;
}

function retortRounds(q: PotionQuality): number {
  const i = QUALITIES.indexOf(q);
  return i === QUALITIES.length - 1 ? RETORT_EXCLUSIVE_ROUNDS : QUALITY_ROUNDS[QUALITIES[i + 1]];
}

/**
 * The potion from the shared effects at the rolled quality, refined by the apparatus:
 * Calcinator adds to amounts; Alembic makes harmful side effects of a potion that isn't a
 * poison one quality weaker (a Bargain one disappears); Retort makes helpful effects last
 * as long as the next quality up. A potion whose effects are all harmful is a poison,
 * except one with Vampirism ("it doesn't work as a poison"). null when nothing is shared.
 */
export function brewPotion(input: {
  shared: readonly string[];
  quality: PotionQuality;
  apparatus: ApparatusSet;
  table: PotionTable;
}): BrewedPotion | null {
  const { shared, quality, apparatus, table } = input;
  if (!shared.length) return null;
  const allHarmful = shared.every(isHarmful);
  const effects = shared.flatMap((effect): PotionEffect[] => {
    const harmful = isHarmful(effect);
    let q: PotionQuality | null = quality;
    if (apparatus.alembic && harmful && !allHarmful) q = weaker(quality);
    if (!q) return [];
    const at = effectStrength(effect, q, table);
    if (!at) return [];
    let { strength, durationRounds } = at;
    if (apparatus.calcinator && strength && AMOUNT_EFFECTS.has(effect)) {
      strength = addToAmount(strength, apparatus.calcinator.bonus);
    }
    if (apparatus.retort && !harmful && durationRounds !== null) durationRounds = retortRounds(q);
    return [{ effect, quality: q, strength, durationRounds, harmful }];
  });
  if (!effects.length) return null;
  return {
    quality,
    poison: allHarmful && !shared.includes('Vampirism'),
    effects,
  };
}

/** "Standard Restore Health": the quality and the main effect (the first helpful one). */
export function suggestedPotionName(potion: BrewedPotion): string {
  const main = potion.effects.find((e) => !e.harmful) ?? potion.effects[0];
  return `${potion.quality} ${main.effect}`.slice(0, 40);
}

// ---------------------------------------------------------------- describing effects

/** "Restore Health 3d6 + 2 (at once)", "Fortify Speed +2 for 5 rounds", "Paralyze for 2 rounds". */
export function potionEffectText(e: PotionEffect): string {
  const strength = e.strength && e.strength !== 'yes' ? ` ${e.strength}` : '';
  const duration =
    e.durationRounds === null
      ? ' (at once)'
      : ` for ${e.durationRounds} round${e.durationRounds === 1 ? '' : 's'}`;
  return `${e.effect}${strength}${duration}`;
}

export function potionEffectsText(effects: readonly PotionEffect[]): string {
  return effects.map(potionEffectText).join('; ');
}

/** An ingredient's first effect at Bargain strength, as eating it gives it. */
export function eatenEffect(effect: string, table: PotionTable): PotionEffect {
  const at = effectStrength(effect, 'Bargain', table);
  return {
    effect,
    quality: 'Bargain',
    strength: at?.strength ?? null,
    durationRounds: at ? at.durationRounds : null,
    harmful: isHarmful(effect),
  };
}
