/**
 * Making enchanted items and scrolls (Armory, Enchanting, "Making an enchanted item" and
 * "The Enchant check"), plus the table's own rule: an effect may be scaled DOWN from the
 * spell, never above it. Pure.
 *
 * - Charge = the soul's value (+ one use's worth with the Bard's Master Enchanter).
 * - Cost per use = ceil(magicka × 3 × strength share × duration share), minimum 1, where a
 *   share is the chosen average roll ÷ the spell's average roll (dice: fewer dice and/or a
 *   smaller die, d12 → d10 → d8 → d6 → d4), chosen ÷ full for fixed amounts and rounds.
 *   Constant enchantments are always on: no duration share. Two spells: costs added.
 * - Uses = charge ÷ cost, rounded down; Constant has none; a scroll has exactly 1 (it needs
 *   charge ≥ cost).
 * - Maker's save DC = 8 + Prof (if proficient in Enchant) + Int mod; spell attack = Prof
 *   (if proficient) + Int mod.
 * - Enchant check DC by the (higher) spell level: 10/12/14/16/18, +4 Constant, +4 a second
 *   spell, -2 a scroll.
 */
import { CustomEnchantment, CustomEnchantmentKind, EnchantedSpell, InventoryItem } from '../models';
import { BrewedPotion, Spell, SpellDamage, SpellLevel, StrikeDamage, UsedDice } from '../models';
import { potionEffectsText } from './alchemy';
import { CatalogEntry, CatalogIndex } from './catalog';
import { SPELL_DEFENSES } from './defenses';
import { DiceExpression, parseDice } from './dice-expression';

/** Enchant check and scroll read DC by spell level rank (1 Novice ... 5 Master). */
export const LEVEL_DC = [10, 12, 14, 16, 18] as const;
export const CONSTANT_DC = 4;
export const SECOND_SPELL_DC = 4;
export const SCROLL_DC = -2;
/** Constant enchantments need a soul of at least this value. */
export const CONSTANT_MIN_SOUL = 400;
/** Custom names: 1 to 40 characters. */
export const MAX_NAME_LENGTH = 40;
/** Die sizes a spell's dice can be scaled down through. */
export const DIE_SIZES = [4, 6, 8, 10, 12] as const;
/** Cost per use = the spell's magicka × 3. */
export const COST_MULTIPLIER = 3;

export const ENCHANT_KINDS: readonly CustomEnchantmentKind[] = [
  'strikes',
  'used',
  'constant',
  'scroll',
];

export const KIND_LABEL: Record<CustomEnchantmentKind, string> = {
  strikes: 'Strikes',
  used: 'Used',
  constant: 'Constant',
  scroll: 'Scroll (Cast Once)',
};

// ---------------------------------------------------------------- the item

export function isParchment(entry: CatalogEntry | undefined): boolean {
  return entry?.category === 'tool' && entry.slot === 'parchment';
}

/** Why the item can't be enchanted at all, or null. */
export function enchantableProblem(entry: CatalogEntry | undefined): string | null {
  if (!entry) return 'This item is still loading';
  if (entry.enchantment || entry.scroll) return `${entry.name} is already enchanted`;
  if (entry.enchantCapacity === null) return `${entry.name} can't be enchanted`;
  return null;
}

export interface KindOption {
  kind: CustomEnchantmentKind;
  ok: boolean;
  /** Why it's unavailable; null when ok. */
  reason: string | null;
}

/**
 * The kinds of enchantment the item can take, each with the reason when it can't:
 * Strikes on weapons and ammunition; Used on any item but parchment (ammunition holds
 * Strikes only: "each piece holds one Strikes use"); Constant on armor, shields, clothing
 * and jewelry with a soul of 400+; Scroll on blank parchment only (and nothing else there).
 */
export function kindOptions(
  item: CatalogEntry,
  soul: number,
  constantMinSoul: number = CONSTANT_MIN_SOUL,
): KindOption[] {
  const parchment = isParchment(item);
  const option = (kind: CustomEnchantmentKind, reason: string | null): KindOption => ({
    kind,
    ok: reason === null,
    reason,
  });
  if (parchment) {
    return ENCHANT_KINDS.map((k) =>
      option(k, k === 'scroll' ? null : 'Blank parchment becomes a scroll'),
    );
  }
  const wearable = ['armor', 'shield', 'clothing'].includes(item.category);
  return [
    option(
      'strikes',
      item.category === 'weapon' || item.category === 'ammunition'
        ? null
        : 'Strikes: weapons and ammunition only',
    ),
    option(
      'used',
      item.category === 'ammunition' ? 'Ammunition holds Strikes only (one use per piece)' : null,
    ),
    option(
      'constant',
      !wearable
        ? 'Constant: armor, shields, clothing and jewelry only'
        : soul < constantMinSoul
          ? `Constant needs a soul of ${constantMinSoul} or more (this one is ${soul})`
          : null,
    ),
    option('scroll', 'Scrolls are written on blank parchment'),
  ];
}

const LEVEL_NAMES: readonly SpellLevel[] = [
  'Novice',
  'Apprentice',
  'Journeyman',
  'Expert',
  'Master',
];

export function levelName(rank: number): SpellLevel {
  return LEVEL_NAMES[Math.min(5, Math.max(1, rank)) - 1];
}

/** Why this spell can't go into the item as this kind, or null. */
export function spellFitProblem(
  item: CatalogEntry,
  spell: Spell,
  kind: CustomEnchantmentKind,
): string | null {
  const capacity = item.enchantCapacity ?? 0;
  if (spell.levelRank > capacity) {
    return `${item.name} holds ${levelName(capacity)} spells at most (${spell.name} is ${spell.level})`;
  }
  if (kind === 'constant' && !spell.constant) {
    return 'Constant needs a spell cast on yourself that lasts a duration';
  }
  if (kind === 'strikes' && spell.target === 'self') {
    return 'Strikes goes off on the target you hit: not a spell on yourself';
  }
  return null;
}

// ---------------------------------------------------------------- scaling

/** Average roll of a dice expression; never below 1 ("1d4-1, minimum 1"). */
export function averageRoll(dice: DiceExpression): number {
  return Math.max(1, (dice.count * (dice.sides + 1)) / 2 + dice.modifier);
}

/** "2d6", "1d4-1". */
export function diceText(dice: DiceExpression): string {
  const mod =
    dice.modifier === 0 ? '' : `${dice.modifier > 0 ? '+' : '-'}${Math.abs(dice.modifier)}`;
  return `${dice.count}d${dice.sides}${mod}`;
}

function tryDice(text: string): DiceExpression | null {
  try {
    return parseDice(text);
  } catch {
    return null;
  }
}

/** The die sizes allowed for scaled dice: the spell's own size and the smaller ones. */
export function dieSizesUpTo(sides: number): number[] {
  const smaller = DIE_SIZES.filter((s) => s < sides);
  return [...smaller, sides];
}

/** What can be scaled: the strength and the duration, with their full values. */
export interface ScaleBounds {
  magnitude: { kind: 'dice'; full: DiceExpression } | { kind: 'amount'; full: number } | null;
  duration: { kind: 'dice'; full: DiceExpression } | { kind: 'rounds'; full: number } | null;
}

export function scaleBounds(spell: Spell): ScaleBounds {
  const m = spell.magnitude;
  const d = spell.effectDuration;
  const mDice = m && 'dice' in m ? tryDice(m.dice) : null;
  const dDice = d && 'dice' in d ? tryDice(d.dice) : null;
  return {
    magnitude: mDice
      ? { kind: 'dice', full: mDice }
      : m && 'amount' in m
        ? { kind: 'amount', full: m.amount }
        : null,
    duration: dDice
      ? { kind: 'dice', full: dDice }
      : d && 'rounds' in d
        ? { kind: 'rounds', full: d.rounds }
        : null,
  };
}

/** The spell at full strength and duration (Constant: no duration). */
export function fullChoice(spell: Spell, kind: CustomEnchantmentKind): EnchantedSpell {
  const b = scaleBounds(spell);
  return {
    spellId: spell.id,
    magnitude: b.magnitude
      ? b.magnitude.kind === 'dice'
        ? diceText(b.magnitude.full)
        : b.magnitude.full
      : null,
    duration:
      kind === 'constant' || !b.duration
        ? null
        : b.duration.kind === 'dice'
          ? diceText(b.duration.full)
          : b.duration.full,
  };
}

/** Share of a dice value: chosen average ÷ full average; null when the choice is invalid. */
function diceShare(full: DiceExpression, chosen: string | number | null): number | null {
  if (typeof chosen !== 'string') return null;
  const c = tryDice(chosen);
  if (!c || c.modifier !== full.modifier) return null;
  if (!Number.isInteger(c.count) || c.count < 1 || c.count > full.count) return null;
  if (!dieSizesUpTo(full.sides).includes(c.sides)) return null;
  return averageRoll(c) / averageRoll(full);
}

function numberShare(full: number, chosen: string | number | null): number | null {
  if (typeof chosen !== 'number' || !Number.isInteger(chosen) || chosen < 1 || chosen > full) {
    return null;
  }
  return chosen / full;
}

/**
 * The strength share × duration share, or a problem when the choice goes above the spell
 * (or isn't a valid value).
 */
export function scaleFactor(
  spell: Spell,
  choice: EnchantedSpell,
  kind: CustomEnchantmentKind,
): { factor: number } | { problem: string } {
  const b = scaleBounds(spell);
  let strength = 1;
  if (b.magnitude) {
    const share =
      b.magnitude.kind === 'dice'
        ? diceShare(b.magnitude.full, choice.magnitude)
        : numberShare(b.magnitude.full, choice.magnitude);
    if (share === null) {
      const max =
        b.magnitude.kind === 'dice' ? diceText(b.magnitude.full) : String(b.magnitude.full);
      return { problem: `${spell.name}: strength from 1 up to ${max}` };
    }
    strength = share;
  } else if (choice.magnitude !== null) {
    return { problem: `${spell.name} has no strength to choose` };
  }
  let duration = 1;
  if (kind === 'constant') {
    if (choice.duration !== null) return { problem: 'Constant is always on: no duration' };
  } else if (b.duration) {
    const share =
      b.duration.kind === 'dice'
        ? diceShare(b.duration.full, choice.duration)
        : numberShare(b.duration.full, choice.duration);
    if (share === null) {
      const max =
        b.duration.kind === 'dice' ? `${diceText(b.duration.full)}` : String(b.duration.full);
      return { problem: `${spell.name}: duration from 1 round up to ${max} rounds` };
    }
    duration = share;
  } else if (choice.duration !== null) {
    return { problem: `${spell.name} has no duration to choose` };
  }
  return { factor: strength * duration };
}

/** Cost per use of one spell: ceil(magicka × 3 × factor), minimum 1. */
export function spellCost(spell: Spell, factor: number): number {
  // The tiny margin keeps 33.0000001 (floating point) from becoming 34.
  return Math.max(1, Math.ceil(spell.magicka * COST_MULTIPLIER * factor - 1e-9));
}

export interface BoundSpell {
  spell: Spell;
  choice: EnchantedSpell;
}

/** The total cost per use (both spells added), or the first problem. */
export function totalCost(
  spells: readonly BoundSpell[],
  kind: CustomEnchantmentKind,
): { cost: number } | { problem: string } {
  let cost = 0;
  for (const { spell, choice } of spells) {
    const f = scaleFactor(spell, choice, kind);
    if ('problem' in f) return f;
    cost += spellCost(spell, f.factor);
  }
  return { cost };
}

// ---------------------------------------------------------------- numbers

/**
 * Charge = the soul's value (Deep Charge, Enchanter 9: half again, rounded down: a Scamp's 100
 * becomes 150); Master Enchanter (Bard) adds one use's worth.
 */
export function fullChargeFor(
  soul: number,
  cost: number,
  masterEnchanter: boolean,
  deepCharge = false,
): number {
  return Math.floor(soul * (deepCharge ? DEEP_CHARGE : 1)) + (masterEnchanter ? cost : 0);
}

export const DEEP_CHARGE = 1.5;
/** Lesser Bindings (Enchanter 14): Constant enchantments from a soul of 200. */
export const LESSER_BINDINGS_MIN_SOUL = 200;
/** Master Artificer (Enchanter 19): made items' save DC and spell attack +2. */
export const MASTER_ARTIFICER_BONUS = 2;
/** Master Enchanter (Bard tale): each magicka point recharges 3. */
export const CHARGE_PER_MAGICKA = 3;

/** Uses: charge ÷ cost rounded down; null for Constant; a scroll 1 (or 0 if too weak). */
export function enchantUses(
  kind: CustomEnchantmentKind,
  charge: number,
  cost: number,
): number | null {
  if (kind === 'constant') return null;
  if (kind === 'scroll') return charge >= cost ? 1 : 0;
  return Math.floor(charge / cost);
}

export interface Maker {
  intMod: number;
  proficiencyBonus: number;
  proficientInEnchant: boolean;
  /** Master Artificer: +2 to both. */
  bonus?: number;
}

export function makerSaveDC(maker: Maker): number {
  return (
    8 + (maker.proficientInEnchant ? maker.proficiencyBonus : 0) + maker.intMod + (maker.bonus ?? 0)
  );
}

export function makerSpellAttack(maker: Maker): number {
  return (
    (maker.proficientInEnchant ? maker.proficiencyBonus : 0) + maker.intMod + (maker.bonus ?? 0)
  );
}

/** The Enchant check DC (and a scroll's read DC without the modifiers). */
export function enchantDC(input: {
  levelRank: number;
  kind: CustomEnchantmentKind;
  secondSpell: boolean;
}): number {
  const base = LEVEL_DC[Math.min(5, Math.max(1, input.levelRank)) - 1];
  return (
    base +
    (input.kind === 'constant' ? CONSTANT_DC : 0) +
    (input.secondSpell ? SECOND_SPELL_DC : 0) +
    (input.kind === 'scroll' ? SCROLL_DC : 0)
  );
}

/** Reading a scroll: the DC for its (highest) spell level. */
export function readDC(levelRank: number): number {
  return enchantDC({ levelRank, kind: 'used', secondSpell: false });
}

/** Ammunition: one enchanting covers as many pieces as the soul gives uses. */
export function ammoPieces(uses: number, stack: number): number {
  return Math.max(0, Math.min(uses, stack));
}

/** The class features that change enchanting (names as in classes.json). */
export interface EnchantFeatures {
  /** Knight, level 14: roll twice, keep the higher. */
  steadyHands: boolean;
  /** Enchanter, level 3: +2 to Enchant checks, 10 minutes instead of an hour. */
  artificer: boolean;
  /** Enchanter, level 6: after a failed make/recharge check, d20 11+ keeps the soul. */
  soulSaver: boolean;
  /** Bard, level 9: items you enchant gain one extra use; recharging with magicka. */
  masterEnchanter: boolean;
  /** Enchanter, level 9: charge = soul × 1.5. */
  deepCharge: boolean;
  /** Enchanter, level 11: a Used or Strikes use can spend one more use to overcharge it. */
  overchargeItem: boolean;
  /** Enchanter, level 14: Constant from a soul of 200. */
  lesserBindings: boolean;
  /** Enchanter, level 19: made items' DC and attack +2; binding a spell from a scroll. */
  masterArtificer: boolean;
}

export const ARTIFICER_BONUS = 2;
export const SOUL_SAVER_MIN = 11;

export function enchantFeatures(featureNames: readonly string[]): EnchantFeatures {
  const has = (name: string) => featureNames.includes(name);
  return {
    steadyHands: has('Steady Hands'),
    artificer: has('Artificer'),
    soulSaver: has('Soul Saver'),
    masterEnchanter: has('Master Enchanter'),
    deepCharge: has('Deep Charge'),
    overchargeItem: has('Overcharge Item'),
    lesserBindings: has('Lesser Bindings'),
    masterArtificer: has('Master Artificer'),
  };
}

/** The lowest soul for a Constant enchantment for this maker. */
export function constantMinSoul(features: Pick<EnchantFeatures, 'lesserBindings'>): number {
  return features.lesserBindings ? LESSER_BINDINGS_MIN_SOUL : CONSTANT_MIN_SOUL;
}

// ---------------------------------------------------------------- names and text

/** Why the name can't be used, or null. */
export function nameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the item a name';
  if (trimmed.length > MAX_NAME_LENGTH) {
    return `Keep the name to ${MAX_NAME_LENGTH} characters (now ${trimmed.length})`;
  }
  return null;
}

/** "Expensive Ring of Mother's Kiss", "Scroll of Firebite", cut to 40 characters. */
export function suggestedName(
  base: CatalogEntry,
  spells: readonly Spell[],
  kind: CustomEnchantmentKind,
): string {
  const of = spells.map((s) => s.name).join(' and ');
  const name = kind === 'scroll' ? `Scroll of ${of}` : `${base.name} of ${of}`;
  return name.length <= MAX_NAME_LENGTH ? name : name.slice(0, MAX_NAME_LENGTH).trimEnd();
}

/** "2d6", "20 points"; "4 rounds", "1d4 rounds". */
export function choiceText(choice: EnchantedSpell): string {
  const parts: string[] = [];
  if (typeof choice.magnitude === 'string') parts.push(choice.magnitude);
  else if (typeof choice.magnitude === 'number') parts.push(String(choice.magnitude));
  if (choice.duration !== null) parts.push(`${choice.duration} rounds`);
  return parts.join(', ');
}

/** "Mother's Kiss (2d6)", "Feather (20)". */
export function boundSpellText({ spell, choice }: BoundSpell): string {
  const detail = choiceText(choice);
  return detail ? `${spell.name} (${detail})` : spell.name;
}

const KIND_VERB: Record<CustomEnchantmentKind, string> = {
  strikes: 'On a hit',
  used: 'Action',
  constant: 'Always on while worn',
  scroll: 'Read to cast',
};

/** The enchantment's text: "Action: Mother's Kiss (2d6)." */
export function enchantmentText(
  kind: CustomEnchantmentKind,
  spells: readonly BoundSpell[],
): string {
  return `${KIND_VERB[kind]}: ${spells.map(boundSpellText).join(' and ')}.`;
}

/** Scales a dice expression the way the chosen dice scale the full dice. */
function scaleDiceLike(
  original: DiceExpression,
  full: DiceExpression,
  chosen: DiceExpression,
): DiceExpression {
  const count = Math.max(1, Math.round((original.count * chosen.count) / full.count));
  const sizes: readonly number[] = DIE_SIZES;
  const steps = Math.max(0, sizes.indexOf(full.sides) - sizes.indexOf(chosen.sides));
  const at = sizes.indexOf(original.sides);
  const sides = at === -1 ? original.sides : sizes[Math.max(0, at - steps)];
  return { count, sides, modifier: original.modifier };
}

/**
 * The spell as bound into an item: its first damage roll uses the chosen dice (later ones
 * shrink the same way), the duration the chosen rounds. Casting from the item or a homemade
 * scroll rolls these.
 */
export function scaledSpell(spell: Spell, choice: EnchantedSpell): Spell {
  const b = scaleBounds(spell);
  let damage = spell.damage;
  if (b.magnitude?.kind === 'dice' && typeof choice.magnitude === 'string') {
    const chosen = tryDice(choice.magnitude);
    if (chosen) {
      const full = b.magnitude.full;
      damage = spell.damage.map((d, i) => {
        if (i === 0) return { ...d, dice: diceText(chosen) };
        const original = tryDice(d.dice);
        return original ? { ...d, dice: diceText(scaleDiceLike(original, full, chosen)) } : d;
      });
    }
  }
  const magnitude =
    choice.magnitude === null
      ? spell.magnitude
      : typeof choice.magnitude === 'string'
        ? { dice: choice.magnitude }
        : { amount: choice.magnitude };
  const effectDuration =
    choice.duration === null
      ? spell.effectDuration
      : typeof choice.duration === 'string'
        ? { dice: choice.duration }
        : { rounds: choice.duration };
  return {
    ...spell,
    damage,
    magnitude,
    effectDuration,
    durationTurns: typeof choice.duration === 'number' ? choice.duration : spell.durationTurns,
  };
}

// ---------------------------------------------------------------- the made item

/** Catalog key of a player-made item: one entry per inventory document. */
export function customKey(itemId: string): string {
  return `custom:${itemId}`;
}

/** The spells of a custom enchantment, resolved; unknown spell ids are skipped. */
export function boundSpells(
  enchantment: CustomEnchantment,
  spellsById: ReadonlyMap<string, Spell>,
): BoundSpell[] {
  return enchantment.spells.flatMap((choice) => {
    const spell = spellsById.get(choice.spellId);
    return spell ? [{ spell, choice }] : [];
  });
}

/**
 * The catalog entry of a player-made item: the base item (stats, weight) under its custom
 * name, with the custom enchantment, so everything else on the sheet treats it like any
 * enchanted item. Homemade scrolls become scrolls with the maker's DC and spell attack.
 */
export function customEntry(
  base: CatalogEntry,
  itemId: string,
  name: string,
  enchantment: CustomEnchantment,
  spellsById: ReadonlyMap<string, Spell>,
): CatalogEntry {
  const spells = boundSpells(enchantment, spellsById);
  const top = spells.reduce(
    (max, s) => (s.spell.levelRank > max.spell.levelRank ? s : max),
    spells[0],
  );
  const text = enchantmentText(enchantment.kind, spells);
  const common = {
    ...base,
    id: customKey(itemId),
    name,
    baseName: base.name,
    price: null,
    enchantCapacity: null,
  };
  if (enchantment.kind === 'scroll') {
    return {
      ...common,
      category: 'scroll',
      stackable: false,
      keyStat: top ? `${top.spell.level} ${top.spell.school}` : 'scroll',
      description: text,
      school: top?.spell.school ?? null,
      spellLevel: top?.spell.level ?? null,
      slot: null,
      scroll: {
        spellId: spells[0]?.spell.id ?? enchantment.spells[0]?.spellId ?? '',
        readDC: readDC(top?.spell.levelRank ?? 1),
        saveDC: enchantment.saveDC,
        spellAttack: enchantment.spellAttack,
        spells: enchantment.spells,
      },
    };
  }
  const counted = enchantment.kind !== 'constant';
  return {
    ...common,
    weapon: base.weapon ? { ...base.weapon, name } : null,
    enchantment: {
      kind: enchantment.kind,
      text,
      uses: counted ? Math.floor(enchantment.fullCharge / enchantment.costPerUse) : null,
      charge: counted ? enchantment.fullCharge : null,
      costPerUse: counted ? enchantment.costPerUse : null,
      usesText: null,
      saveDC: enchantment.saveDC,
      spellAttack: enchantment.spellAttack,
      strikeDamage: enchantment.kind === 'strikes' ? strikeDamageOf(spells) : null,
      usedDice: enchantment.kind === 'used' ? usedDiceOf(spells) : null,
      defenses:
        enchantment.kind === 'constant'
          ? spells.flatMap(({ spell }) => SPELL_DEFENSES[spell.id] ?? [])
          : [],
    },
  };
}

/**
 * The dice a custom Strikes enchantment rolls on a hit: each bound spell's damage at the
 * chosen strength ("on a failed save" when the target saves against it).
 */
export function strikeDamageOf(spells: readonly BoundSpell[]): StrikeDamage[] {
  return spells.flatMap(({ spell, choice }) =>
    scaledSpell(spell, choice).damage.map((d) => ({
      dice: d.dice,
      type: [damageTypeText(d), d.when === 'failedSave' ? failedSaveText(spell) : '']
        .filter(Boolean)
        .join(' '),
    })),
  );
}

function damageTypeText(d: SpellDamage): string {
  return d.attribute
    ? `${d.attribute} ${d.type === 'damageAttribute' ? 'damage' : 'drain'}`
    : d.type;
}

function failedSaveText(spell: Spell): string {
  return `on a failed ${spell.save ?? ''} save`.replace('  ', ' ');
}

/** Restoration groups whose magnitude dice heal (Health, fatigue, temporary points, attributes). */
const HEALING_GROUPS = new Set([
  'Restore Derived Attribute',
  'Fortify Derived Attribute',
  'Restore Attribute',
]);

/**
 * The dice a custom Used enchantment rolls: each bound spell's damage at the chosen
 * strength (after the spell attack hits, on a failed save, half on a success) and the
 * healing of restoring spells (named after the spell).
 */
export function usedDiceOf(spells: readonly BoundSpell[]): UsedDice[] {
  return spells.flatMap(({ spell, choice }) => {
    const scaled = scaledSpell(spell, choice);
    const damage = scaled.damage.map((d): UsedDice => {
      const when =
        d.when === 'failedSave'
          ? d.halfOnSave
            ? 'half on a successful save'
            : failedSaveText(spell)
          : '';
      const type = [damageTypeText(d), when && `(${when})`].filter(Boolean).join(' ');
      return d.when === 'hit' ? { dice: d.dice, type, onHit: true } : { dice: d.dice, type };
    });
    const m = scaled.magnitude;
    const healing =
      !damage.length && m && 'dice' in m && HEALING_GROUPS.has(spell.group)
        ? [{ dice: m.dice, type: spell.name }]
        : [];
    return [...damage, ...healing];
  });
}

/**
 * The catalog entry of a brewed potion (catalogId BREWED_POTION_ID): a potion, or a
 * poison when every effect is harmful, under its custom name. It has no price.
 */
export function brewedEntry(itemId: string, name: string, brew: BrewedPotion): CatalogEntry {
  const text = potionEffectsText(brew.effects);
  return {
    id: customKey(itemId),
    name,
    category: brew.poison ? 'poison' : 'potion',
    price: null,
    weight: null,
    rarity: 'common',
    stackable: false,
    keyStat: `${brew.quality} brew`,
    baseName: `Brewed ${brew.poison ? 'poison' : 'potion'} (${brew.quality})`,
    weapon: null,
    armor: null,
    shield: null,
    clothingSlot: null,
    enchantment: null,
    scroll: null,
    potion: { quality: brew.quality, poison: brew.poison, effects: brew.effects },
    ingredientEffects: null,
    soulCapacity: null,
    reusableGem: false,
    durability: null,
    repairTool: null,
    armorRating: null,
    enchantCapacity: null,
    skill: null,
    armorType: null,
    slot: 'Brewed',
    material: null,
    quality: brew.quality,
    school: null,
    spellLevel: null,
    description: text,
    note: null,
    where: null,
  };
}

/**
 * The catalog with an entry for every player-made item in the inventory (key
 * customKey(id)); entryOf() picks it for those items.
 */
export function withCustomEntries(
  catalog: CatalogIndex,
  items: readonly (InventoryItem & { id: string })[],
  spellsById: ReadonlyMap<string, Spell>,
): CatalogIndex {
  const custom = items.filter((i) => (i.customEnchantment || i.brew) && i.customName);
  if (!custom.length) return catalog;
  const map = new Map(catalog);
  for (const item of custom) {
    if (item.brew) {
      map.set(customKey(item.id), brewedEntry(item.id, item.customName!, item.brew));
      continue;
    }
    const base = catalog.get(item.catalogId);
    if (!base) continue;
    map.set(
      customKey(item.id),
      customEntry(base, item.id, item.customName!, item.customEnchantment!, spellsById),
    );
  }
  return map;
}
