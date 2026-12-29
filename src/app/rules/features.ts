/**
 * The feature engine: which features a character has (class, specialty and tales from the
 * level history, racial traits, birthsign features), which of their modifiers apply now,
 * their uses and costs, and the numbers they change. Pure: no Angular. The data is the
 * `effect` of each feature in classes.json, races.json and birthsigns.json
 * (models/feature-effect.model.ts).
 */
import {
  AttributeId,
  Birthsign,
  ByLevel,
  FeatureCost,
  FeatureDC,
  FeatureEffect,
  FeatureModifier,
  FeatureReset,
  FeatureResult,
  FeatureWhen,
  FightingStyle,
  FortifyEffect,
  NoteTarget,
  Race,
  RollPart,
  Spell,
  SpellFilter,
  SpellSchool,
  UsesCount,
  Weapon,
  WeaponFilter,
} from '../models';
import { Defense } from './defenses';
import { LevelState } from './levels';
import { ModeSource } from './roll-mode';
import { ammoKind } from './ammunition';

/** 'item': a worn Constant item, for its modifiers only (rules/constant-items.ts). */
export type FeatureOrigin = 'class' | 'subclass' | 'tale' | 'race' | 'birthsign' | 'item';

/** A feature the character has now. */
export interface ActiveFeature {
  /**
   * Key in the play state's powerUses and activeFeatures: "feature:<id>" for class,
   * specialty and tale features, "race:<name>" and "birthsign:<name>" for racial traits and
   * birthsign features (the keys race and birthsign powers always had).
   */
  key: string;
  id: string;
  name: string;
  text: string;
  /** "Mage", "Wizard", "Tale", the race's or the birthsign's name. */
  source: string;
  origin: FeatureOrigin;
  /** The level it was gained at (class features); null for race and birthsign. */
  level: number | null;
  effect: FeatureEffect;
}

export function featureKey(origin: FeatureOrigin, id: string, name: string): string {
  if (origin === 'race') return `race:${name}`;
  if (origin === 'birthsign') return `birthsign:${name}`;
  return `feature:${id}`;
}

/**
 * Every feature the character has: racial traits, birthsign features, then the class,
 * specialty and tale features gained up to the level (levelState, so levelling down removes
 * them). The Fighting Style feature carries the chosen style's modifiers.
 */
export function activeFeatures(input: {
  levels: LevelState;
  race: Race;
  birthsign: Birthsign;
  fightingStyle?: FightingStyle | null;
}): ActiveFeature[] {
  const { levels, race, birthsign, fightingStyle } = input;
  const make = (
    origin: FeatureOrigin,
    f: { id: string; name: string; text: string; effect: FeatureEffect },
    source: string,
    level: number | null,
  ): ActiveFeature => ({
    key: featureKey(origin, f.id, f.name),
    id: f.id,
    name: f.name,
    text: f.text,
    source,
    origin,
    level,
    effect: f.effect,
  });
  return [
    ...race.traits.map((t) => make('race', t, race.name, null)),
    ...birthsign.features.map((f) => make('birthsign', f, birthsign.name, null)),
    ...levels.features.map((g) => {
      const feature = make(g.kind, g.feature, g.owner, g.level);
      if (g.feature.id === 'fighting-style' && fightingStyle?.modifiers?.length) {
        return {
          ...feature,
          name: `Fighting Style: ${fightingStyle.name}`,
          effect: { ...feature.effect, modifiers: fightingStyle.modifiers },
        };
      }
      return feature;
    }),
  ];
}

/** What `when` conditions are checked against (worked out from the equipment and conditions). */
export interface FeatureConditions {
  wearingArmor: boolean;
  heavyArmor: boolean;
  notHeavyLoad: boolean;
  shield: boolean;
  dualWielding: boolean;
  emptyOffHand: boolean;
  bladeDiscipline: boolean;
  conscious: boolean;
  undeadSummon: boolean;
}

/** A modifier that applies now, with the feature it comes from. */
export interface AppliedModifier {
  modifier: FeatureModifier;
  feature: ActiveFeature;
  /** The option picked when its toggle was turned on (Seven Graces: an attribute id). */
  choice: string | null;
}

export function isToggleOn(feature: ActiveFeature, toggles: Record<string, string>): boolean {
  return feature.effect.kind === 'toggle' && feature.key in toggles;
}

/** Whether every condition holds. `toggle:<id>` holds while that feature's toggle is on. */
export function whenHolds(
  when: readonly FeatureWhen[] | undefined,
  conditions: FeatureConditions,
  toggledOn: ReadonlySet<string>,
): boolean {
  return (when ?? []).every((w) => {
    if (w.startsWith('toggle:')) return toggledOn.has(w.slice('toggle:'.length));
    switch (w) {
      case 'noArmor':
        return !conditions.wearingArmor;
      case 'noHeavyArmor':
        return !conditions.heavyArmor;
      default:
        return conditions[w as keyof FeatureConditions];
    }
  });
}

/**
 * The modifiers that apply now: those of passives, powers and reactions, and of toggles
 * that are on, whose `when` holds. With `conditions` null (an early pass, before the
 * equipment and pools are known) only modifiers without a `when` count.
 */
export function appliedModifiers(
  features: readonly ActiveFeature[],
  toggles: Record<string, string>,
  conditions: FeatureConditions | null,
): AppliedModifier[] {
  const toggledOn = new Set(features.filter((f) => isToggleOn(f, toggles)).map((f) => f.id));
  return features.flatMap((feature) => {
    if (feature.effect.kind === 'toggle' && !toggledOn.has(feature.id)) return [];
    const choice = toggles[feature.key] || null;
    return (feature.effect.modifiers ?? [])
      .filter((m) =>
        conditions ? whenHolds(m.when, conditions, toggledOn) : !(m.when ?? []).length,
      )
      .map((modifier) => ({ modifier, feature, choice }));
  });
}

/** Modifiers of one type, narrowed. */
export function ofType<T extends FeatureModifier['type']>(
  applied: readonly AppliedModifier[],
  type: T,
): (AppliedModifier & { modifier: Extract<FeatureModifier, { type: T }> })[] {
  return applied.filter(
    (a): a is AppliedModifier & { modifier: Extract<FeatureModifier, { type: T }> } =>
      a.modifier.type === type,
  );
}

/** The value for the class level: the entry with the highest level key at or below it. */
export function byLevel<T>(value: ByLevel<T>, level: number): T | null {
  if (typeof value !== 'object' || value === null || !('byLevel' in value)) return value as T;
  let found: T | null = null;
  let best = 0;
  for (const [key, v] of Object.entries(value.byLevel)) {
    const at = Number(key);
    if (at <= level && at >= best) {
      best = at;
      found = v;
    }
  }
  return found;
}

export interface UsesContext {
  level: number;
  proficiencyBonus: number;
  mods: Record<AttributeId, number>;
}

/** How many uses a count gives: a number, Prof, an attribute mod (min), or by level. */
export function usesCountValue(count: UsesCount, ctx: UsesContext): number {
  if (typeof count === 'number') return count;
  if (count === 'prof') return ctx.proficiencyBonus;
  if ('attribute' in count) return Math.max(count.min, ctx.mods[count.attribute]);
  return byLevel(count, ctx.level) ?? 0;
}

/** Max uses and reset after upgrades from other features (Guild Champion, Well-Rehearsed). */
export function featureUses(
  feature: ActiveFeature,
  applied: readonly AppliedModifier[],
  ctx: UsesContext,
): { max: number; reset: FeatureReset } | null {
  const base = feature.effect.uses;
  if (!base) return null;
  const count =
    ofType(applied, 'uses')
      .filter((a) => a.modifier.feature === feature.id)
      .map((a) => a.modifier.count)
      .at(-1) ?? base.count;
  const reset =
    ofType(applied, 'reset')
      .filter((a) => a.modifier.feature === feature.id)
      .map((a) => a.modifier.reset)
      .at(-1) ?? base.reset;
  return { max: usesCountValue(count, ctx), reset };
}

/**
 * A feature's cost after upgrades (Master of the Isle: Blink costs no fatigue). `base` is its
 * damage option's own cost, upgraded the same way (Clawmaster: Stunning Strike 3 → 2).
 */
export function featureCost(
  feature: ActiveFeature,
  applied: readonly AppliedModifier[],
  base: FeatureCost = feature.effect.cost ?? {},
): FeatureCost {
  let cost: FeatureCost = { ...base };
  for (const { modifier } of ofType(applied, 'featureCost')) {
    if (modifier.feature !== feature.id) continue;
    if (modifier.free) cost = {};
    else if (modifier.fatigue !== undefined) cost = { ...cost, fatigue: modifier.fatigue };
  }
  return cost;
}

/** A feature's duration after upgrades (Master of the Bottle: Liquid Courage, 10 minutes). */
export function featureDuration(
  feature: ActiveFeature,
  applied: readonly AppliedModifier[],
): string | null {
  return (
    ofType(applied, 'duration')
      .filter((a) => a.modifier.feature === feature.id)
      .at(-1)?.modifier.duration ??
    feature.effect.duration ??
    null
  );
}

/** One technique of Disciplined Breath. */
export interface Technique {
  label: string;
  fatigue: number;
  text: string;
}

/** Techniques after upgrades: changed ones (Intoxicating Strikes), then new ones (Whirling Steps). */
export function upgradedTechniques(
  feature: Pick<ActiveFeature, 'id'>,
  options: readonly Technique[],
  applied: readonly AppliedModifier[],
): Technique[] {
  let all = [...options];
  for (const { modifier: m } of ofType(applied, 'technique')) {
    if (m.feature !== feature.id) continue;
    all = all.some((t) => t.label === m.label)
      ? all.map((t) =>
          t.label === m.label ? { ...t, text: m.text, fatigue: m.fatigue ?? t.fatigue } : t,
        )
      : [...all, { label: m.label, text: m.text, fatigue: m.fatigue ?? 0 }];
  }
  return all;
}

/** Extra damage dice of a shout that deals damage (Dragon Aspect: +2d6 on Fire Breath). */
export function shoutDiceBonuses(
  applied: readonly AppliedModifier[],
  shoutId: string,
): { label: string; dice: string }[] {
  return ofType(applied, 'shoutDice')
    .filter((a) => a.modifier.shouts.includes(shoutId))
    .map((a) => ({ label: a.feature.name, dice: a.modifier.dice }));
}

/** Whether a spell matches a filter (every given field). */
export function spellMatches(
  spell: Pick<Spell, 'id' | 'school' | 'level' | 'group' | 'attack'>,
  filter: SpellFilter,
  devotedSchools: readonly SpellSchool[] = [],
): boolean {
  return (
    (!filter.levels || filter.levels.includes(spell.level)) &&
    (!filter.schools || filter.schools.includes(spell.school)) &&
    (!filter.ids || filter.ids.includes(spell.id)) &&
    (!filter.groups || filter.groups.includes(spell.group)) &&
    (!filter.devoted || devotedSchools.includes(spell.school)) &&
    (!filter.touch || spell.attack === 'melee')
  );
}

/** Whether a weapon matches a filter (every given field). Unarmed strikes are not weapons. */
export function weaponMatches(weapon: Weapon, filter: WeaponFilter | undefined): boolean {
  if (!filter) return true;
  const unarmed = weapon.skill === 'Hand-to-hand';
  if (filter.unarmed && !unarmed) return false;
  const ranged = weapon.skill === 'Marksman';
  // Strength attacks: Strength weapons, and unarmed strikes made with Strength.
  const strength =
    ['Long Blade', 'Axe', 'Blunt Weapon'].includes(weapon.skill) ||
    (unarmed && weapon.damageAttribute === 'strength');
  return (
    (!filter.skills || filter.skills.includes(weapon.skill)) &&
    (!filter.melee || !ranged) &&
    (!filter.ranged || ranged) &&
    (!filter.shoots || ammoKind(weapon) !== null) &&
    (!filter.hands || weapon.hands === filter.hands) &&
    (!filter.strength || strength)
  );
}

/**
 * The magicka cost with its breakdown (Mage Efficient Casting, Healer Mender, half-cost
 * features...): "Magicka 5", "Efficient Casting -1". Order (decided with the player): free
 * makes it 0; otherwise half (round up) first, then ×0.9 (round down), then flat reductions,
 * never below 1 (a free cast beats that minimum).
 */
export function spellCostParts(
  spell: Pick<Spell, 'id' | 'school' | 'level' | 'group' | 'attack' | 'magicka'>,
  applied: readonly AppliedModifier[],
  devotedSchools: readonly SpellSchool[] = [],
): RollPart[] {
  const parts: RollPart[] = [{ label: 'Magicka', value: spell.magicka }];
  const mods = ofType(applied, 'spellCost').filter((a) =>
    spellMatches(spell, a.modifier.spells, devotedSchools),
  );
  const free = mods.find((a) => a.modifier.free);
  if (free) {
    if (spell.magicka > 0) parts.push({ label: free.feature.name, value: -spell.magicka });
    return parts;
  }
  let cost = spell.magicka;
  for (const a of mods.filter((m) => m.modifier.half)) {
    const after = Math.ceil(cost / 2);
    if (after !== cost) parts.push({ label: `${a.feature.name} (half)`, value: after - cost });
    cost = after;
  }
  for (const a of mods.filter((m) => m.modifier.times !== undefined)) {
    const after = Math.floor(cost * a.modifier.times!);
    if (after !== cost) parts.push({ label: a.feature.name, value: after - cost });
    cost = after;
  }
  for (const a of mods.filter((m) => m.modifier.minus !== undefined)) {
    const after = Math.max(1, cost - a.modifier.minus!);
    if (after !== cost) parts.push({ label: a.feature.name, value: after - cost });
    cost = Math.min(cost, after);
  }
  return parts;
}

/** Flat bonuses of one type ('ac', 'save', 'movement', 'attackBonus') as labelled parts. */
export function bonusParts(
  applied: readonly AppliedModifier[],
  type: 'ac' | 'save' | 'movement' | 'attackBonus',
): RollPart[] {
  return applied
    .filter((a) => a.modifier.type === type)
    .map((a) => ({
      label: a.feature.name,
      value: (a.modifier as { value: number }).value,
    }));
}

/** Weapon hit bonuses for this weapon (Marksman style +2, Blade Discipline +1, Berserk +10). */
export function weaponHitBonuses(applied: readonly AppliedModifier[], weapon: Weapon): RollPart[] {
  return [
    ...ofType(applied, 'hit')
      .filter((a) => weaponMatches(weapon, a.modifier.weapons))
      .map((a) => ({ label: a.feature.name, value: a.modifier.value })),
    ...bonusParts(applied, 'attackBonus'),
  ];
}

/** Bonuses to one skill's checks (Surefeet +1 Acrobatics). */
export function skillBonuses(applied: readonly AppliedModifier[], skill: string): RollPart[] {
  return ofType(applied, 'skillBonus')
    .filter((a) => a.modifier.skill === skill)
    .map((a) => ({ label: a.feature.name, value: a.modifier.value }));
}

/** Flat weapon damage bonuses (Duelist +2, Battle Fury +2) for this weapon. */
export function weaponDamageBonuses(
  applied: readonly AppliedModifier[],
  weapon: Weapon,
  level: number,
): RollPart[] {
  return ofType(applied, 'damage')
    .filter((a) => a.modifier.value !== undefined && weaponMatches(weapon, a.modifier.weapons))
    .map((a) => ({ label: a.feature.name, value: byLevel(a.modifier.value!, level) ?? 0 }));
}

/** Extra damage dice for this weapon (Berserk +1d6), each rolled with the weapon. */
export function weaponDamageDice(
  applied: readonly AppliedModifier[],
  weapon: Weapon,
): { label: string; dice: string }[] {
  return ofType(applied, 'damage')
    .filter((a) => a.modifier.dice && weaponMatches(weapon, a.modifier.weapons))
    .map((a) => ({ label: a.feature.name, dice: a.modifier.dice! }));
}

/** How much a weapon's critical range widens (Blade Discipline 1, Master's Precision 1 more). */
export function weaponCritWidening(applied: readonly AppliedModifier[], weapon: Weapon): number {
  return ofType(applied, 'critRange')
    .filter((a) => !a.modifier.spells && weaponMatches(weapon, a.modifier.weapons))
    .reduce((sum, a) => sum + a.modifier.value, 0);
}

/** Brutal Critical: a critical hit with this weapon rolls one extra weapon die (the feature). */
export function critExtraDieFor(
  applied: readonly AppliedModifier[],
  weapon: Weapon,
): string | null {
  return (
    ofType(applied, 'critExtraDie').find((a) => weaponMatches(weapon, a.modifier.weapons))?.feature
      .name ?? null
  );
}

/** The unarmed strike die from Martial Arts at this level, or null (not a Monk). */
export function unarmedDie(applied: readonly AppliedModifier[], level: number): string | null {
  const found = ofType(applied, 'unarmedDie')[0];
  return found ? (byLevel(found.modifier.dice, level) ?? null) : null;
}

/** Two-Handed: damage dice of this weapon that roll `max` or less are rerolled once. */
export function rerollLowFor(
  applied: readonly AppliedModifier[],
  weapon: Weapon,
): { max: number; label: string } | null {
  const found = ofType(applied, 'rerollLow').find((a) => weaponMatches(weapon, a.modifier.weapons));
  return found ? { max: found.modifier.max, label: found.feature.name } : null;
}

/** A purchase discount (Trader's Eye: 10%): its percent and the feature's name. */
export interface PriceDiscount {
  percent: number;
  label: string;
}

/** The best purchase discount among these features' modifiers, or null. */
export function priceDiscountOf(
  features: readonly { name: string; effect: FeatureEffect }[],
): PriceDiscount | null {
  let best: PriceDiscount | null = null;
  for (const f of features) {
    for (const m of f.effect.modifiers ?? []) {
      if (m.type === 'priceDiscount' && (!best || m.percent > best.percent)) {
        best = { percent: m.percent, label: f.name };
      }
    }
  }
  return best;
}

/** A price after a discount, rounded down (decided with the player): 55 at -10% is 49. */
export function discountedPrice(price: number, discount: PriceDiscount | null): number {
  return discount ? Math.floor((price * (100 - discount.percent)) / 100) : price;
}

/** Whether a modifier of this type applies (Twin Blades' offHandMod, Conditioned...). */
export function hasModifier(
  applied: readonly AppliedModifier[],
  type: FeatureModifier['type'],
): AppliedModifier | null {
  return applied.find((a) => a.modifier.type === type) ?? null;
}

/** Attacks per Attack action: the highest Extra Attack count, else 1. */
export function attacksPerAction(applied: readonly AppliedModifier[]): number {
  return Math.max(1, ...ofType(applied, 'attacks').map((a) => a.modifier.count));
}

/**
 * An extra damage roll offered when a hit's damage is rolled: from a power that spends a use
 * or a cost (Charged Steel, Holy Strike), or from a modifier that applies now (Feint while it is
 * on, Sneak Attack).
 */
export interface DamageOptionSource {
  /** Unique: "<feature key>#<index>". */
  key: string;
  feature: ActiveFeature;
  label: string;
  /** '' for an option without dice (Stunning Strike: an effect with a save). */
  dice: string;
  weapons?: WeaponFilter;
  cost: FeatureCost;
  /** The save it calls for (Stunning Strike: Endurance save, 8 + Prof + Agi mod). */
  dc?: FeatureDC;
  /** A power's option: spends one of the feature's uses. */
  spendsUse: boolean;
  /** Ends the feature's toggle when used (Feint). */
  endsToggle: boolean;
  /** Writ of Execution: + value per die (Sneak Attack vs the mark). */
  perDie?: { value: number; label: string };
  /** Damage the target takes afterwards (Rending Claws: bleeding), up to `stacks` at a time. */
  later?: { dice: string; label: string; stacks: number };
  /** Clawmaster: Stunning Strike also does this, without its cost. */
  also?: { name: string; label: string; dc?: FeatureDC };
}

/** The dice of a feature's damage option after upgrades (Paragon: Charged Steel 2d8). */
function optionDice(
  feature: ActiveFeature,
  index: number,
  base: ByLevel<string> | undefined,
  applied: readonly AppliedModifier[],
  level: number,
): string | null {
  const upgrade = ofType(applied, 'dice')
    .filter((a) => a.modifier.feature === feature.id && (a.modifier.option ?? 0) === index)
    .at(-1);
  if (upgrade) return upgrade.modifier.dice;
  return base === undefined ? null : byLevel(base, level);
}

export function damageOptionSources(
  features: readonly ActiveFeature[],
  applied: readonly AppliedModifier[],
  level: number,
): DamageOptionSource[] {
  const fromPowers = features.flatMap((feature) => {
    if (feature.effect.kind !== 'power' && feature.effect.kind !== 'reaction') return [];
    const options = (feature.effect.result ?? []).filter((r) => r.type === 'damageOption');
    return options.flatMap((r, i): DamageOptionSource[] => {
      if (r.type !== 'damageOption') return [];
      const dice = optionDice(feature, i, r.dice, applied, level);
      if (!dice) return [];
      return [
        {
          key: `${feature.key}#${i}`,
          feature,
          label: r.label,
          dice,
          weapons: r.weapons,
          cost: featureCost(feature, applied),
          spendsUse: !!feature.effect.uses,
          endsToggle: false,
        },
      ];
    });
  });
  const fromModifiers = ofType(applied, 'damageOption').flatMap((a, i): DamageOptionSource[] => {
    const index = (a.feature.effect.modifiers ?? [])
      .filter((m) => m.type === 'damageOption')
      .indexOf(a.modifier);
    const upgrade = ofType(applied, 'dice')
      .filter((d) => d.modifier.feature === a.feature.id)
      .at(-1)?.modifier;
    const later = a.modifier.later && {
      label: a.modifier.later.label,
      dice: upgrade?.dice ?? a.modifier.later.dice,
      stacks: upgrade?.stacks ?? 1,
    };
    // No dice: an effect with a save (Stunning Strike, Mystic Strike, Rending Claws).
    const dice = later
      ? ''
      : (optionDice(a.feature, Math.max(0, index), a.modifier.dice, applied, level) ?? '');
    const label =
      ofType(applied, 'optionLabel')
        .filter((l) => l.modifier.feature === a.feature.id)
        .at(-1)?.modifier.label ?? a.modifier.label;
    return [
      {
        key: `${a.feature.key}~${i}`,
        feature: a.feature,
        label: later
          ? label.replace('{dice}', later.dice) +
            (later.stacks > 1 ? `, stacks up to ${later.stacks} times` : '')
          : label,
        dice,
        ...(later ? { later } : {}),
        weapons: a.modifier.weapons,
        cost: featureCost(a.feature, applied, a.modifier.cost ?? {}),
        ...(a.modifier.dc ? { dc: a.modifier.dc } : {}),
        spendsUse: false,
        endsToggle: !!a.modifier.endsToggle,
      },
    ];
  });
  const all = [...fromPowers, ...fromModifiers];
  const also = ofType(applied, 'optionAlso');
  return all.map((o) => {
    const extra = also.find((a) => a.modifier.feature === o.feature.id);
    const other = extra && all.find((x) => x.feature.id === extra.modifier.also);
    return other
      ? { ...o, also: { name: extra.feature.name, label: other.label, dc: other.dc } }
      : o;
  });
}

/** Spell Save DC bonuses for a school (Enchanting Voice +1 to Illusion). */
export function saveDCBonuses(
  applied: readonly AppliedModifier[],
  school: SpellSchool,
): RollPart[] {
  return ofType(applied, 'saveDC')
    .filter((a) => a.modifier.schools.includes(school))
    .map((a) => ({ label: a.feature.name, value: a.modifier.value }));
}

/** How much a critical range widens for spell attacks (Spell Critical: 1, so 19-20). */
export function spellCritWidening(applied: readonly AppliedModifier[]): number {
  return ofType(applied, 'critRange')
    .filter((a) => a.modifier.spells)
    .reduce((sum, a) => sum + a.modifier.value, 0);
}

/**
 * What gives a roll advantage or disadvantage. A modifier for one attribute, some skills or
 * some weapons needs the matching `filter` (a Strength skill check is a Strength check).
 */
export function featureModes(
  applied: readonly AppliedModifier[],
  on: 'save' | 'check' | 'attack' | 'initiative',
  filter: { attribute?: AttributeId; skill?: string; weapon?: Weapon } = {},
): ModeSource[] {
  return ofType(applied, 'rollMode')
    .filter(({ modifier: m }) => m.on === on)
    .filter(({ modifier: m }) => !m.attribute || m.attribute === filter.attribute)
    .filter(({ modifier: m }) => !m.skills || (!!filter.skill && m.skills.includes(filter.skill)))
    .filter(
      ({ modifier: m }) =>
        !m.weapons || (!!filter.weapon && weaponMatches(filter.weapon, m.weapons)),
    )
    .map(({ modifier: m, feature }) => ({
      mode: m.mode,
      source: feature.name,
      situation: m.situation ?? null,
    }));
}

/** Reminders for a roll type (extra rules the player applies). */
export function notesFor(
  applied: readonly AppliedModifier[],
  on: NoteTarget,
  filter: {
    attribute?: AttributeId;
    spell?: Pick<Spell, 'id' | 'school' | 'level' | 'group' | 'attack'>;
    words?: number;
  } = {},
  devotedSchools: readonly SpellSchool[] = [],
): string[] {
  return ofType(applied, 'note')
    .filter((a) => a.modifier.on === on)
    .filter((a) => !a.modifier.attribute || a.modifier.attribute === filter.attribute)
    // A shout of other words; without `words` (the shouts list) every note shows.
    .filter((a) => !a.modifier.words || !filter.words || a.modifier.words === filter.words)
    .filter(
      (a) =>
        !a.modifier.spells ||
        (filter.spell !== undefined &&
          spellMatches(filter.spell, a.modifier.spells, devotedSchools)),
    )
    .map((a) => `${a.feature.name}: ${a.modifier.text}`);
}

/** Fortify effects from the features (Adrenaline Rush +5 Strength), with stable ids. */
export function featureFortifyEffects(applied: readonly AppliedModifier[]): FortifyEffect[] {
  return ofType(applied, 'fortify').map((a, i) => ({
    id: `${a.feature.key}#${i}`,
    source: a.feature.name,
    target: a.modifier.target,
    amount: a.modifier.amount,
  }));
}

/** Check bonuses for an attribute (Seven Graces: +1 to the picked attribute's checks). */
export function checkBonuses(
  applied: readonly AppliedModifier[],
  attribute: AttributeId,
): RollPart[] {
  return ofType(applied, 'checkBonus')
    .filter((a) =>
      a.modifier.attribute === 'chosen'
        ? a.choice === attribute
        : a.modifier.attribute === attribute,
    )
    .map((a) => ({ label: a.feature.name, value: a.modifier.value }));
}

/** Feature defenses (Battle Fury: resistance to physical damage). */
export function featureDefenses(applied: readonly AppliedModifier[]): Defense[] {
  return ofType(applied, 'defense').map((a) => ({
    defense: a.modifier.defense,
    to: a.modifier.to,
    source: a.feature.name,
  }));
}

/** Modifier types the sheet applies (later batches add the rest). */
const SUPPORTED_MODIFIERS = new Set<FeatureModifier['type']>([
  'spellCost',
  'ac',
  'hit',
  'attackBonus',
  'skillBonus',
  'damage',
  'save',
  'diseaseSave',
  'saveDC',
  'spellDamage',
  'movement',
  'jackOfAllTrades',
  'expertise',
  'saveProficiency',
  'defense',
  'healingBonus',
  'healingMax',
  'conditionImmune',
  'noCasting',
  'fortify',
  'checkBonus',
  'note',
  'rollMode',
  'overcharge',
  'uses',
  'reset',
  'featureCost',
  'dc',
  'rollButton',
  'critRange',
  'rerollLow',
  'offHandMod',
  'dualWieldAny',
  'attacks',
  'exertionCost',
  'noHeavyArmorFatigue',
  'potionBonus',
  'damageOption',
  'dice',
  'optionLabel',
  'optionAlso',
  'duration',
  'technique',
  'shoutDice',
  'spellAutoHit',
  'skillFloor',
  'blockWithWeapon',
  'sneakAttackPerDie',
  'sneakAttackSpells',
  'absorbingBlade',
  'critExtraDie',
  'unarmedDie',
  'unarmedAttack',
  'allowInHeavyArmor',
  'initiativeFatigue',
  'initiativeRegain',
  'songOfRest',
  'durationMultiplier',
  'creature',
  'priceDiscount',
  'voiceEachTurn',
  'enchantCharge',
  'constantSoulMin',
  'makerBonus',
  'overchargeItem',
  'rechargeWithMagicka',
  'repair',
  'armorFloor',
]);

/** Result types the sheet carries out (later batches add the rest). */
const SUPPORTED_RESULTS = new Set<FeatureResult['type']>([
  'heal',
  'restore',
  'spend',
  'tempHealth',
  'setHealth',
  'amount',
  'spendFatigue',
  'addCondition',
  'removeCondition',
  'cureDisease',
  'roll',
  'freeCast',
  'spellAttack',
  'hitDiceHeal',
  'meditation',
  'spendUse',
  'dc',
  'damageOption',
  'reroll',
  'succeed',
  'critical',
  'halveDamage',
  'techniques',
  'escalatingSave',
  'voiceStep',
  'longSummon',
  'control',
  'companionStands',
  'voiceKept',
  'freeScroll',
  'bindFromScroll',
]);

function modifierSupported(m: FeatureModifier): boolean {
  if (!SUPPORTED_MODIFIERS.has(m.type)) return false;
  if (
    m.when?.some((w) => w === 'dualWielding' || w === 'bladeDiscipline' || w === 'emptyOffHand')
  ) {
    return ['hit', 'damage', 'ac', 'critRange'].includes(m.type);
  }
  return true;
}

/**
 * Whether the sheet carries out everything a feature does. Other features still show their
 * text (and a use counter if they have uses), and the player applies the rest by hand.
 */
export function automated(effect: FeatureEffect): boolean {
  if (effect.kind === 'inPlay') return false;
  return (
    (effect.modifiers ?? []).every(modifierSupported) &&
    (effect.result ?? []).every((r) => SUPPORTED_RESULTS.has(r.type)) &&
    (effect.onEnd ?? []).every((r) => SUPPORTED_RESULTS.has(r.type))
  );
}

/** The keys a short rest resets: every feature whose uses come back on a short rest. */
export function shortRestKeys(
  features: readonly ActiveFeature[],
  applied: readonly AppliedModifier[],
  ctx: UsesContext,
): string[] {
  return features.filter((f) => featureUses(f, applied, ctx)?.reset === 'short').map((f) => f.key);
}
