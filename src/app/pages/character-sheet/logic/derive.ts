/**
 * Every number the character sheet shows, worked out with the rules functions from what is
 * saved (the character's choices and play state) and the inventory. Nothing here is
 * stored. Pure: tested without Angular.
 */
import {
  ArmorData,
  AttributeId,
  CasterTrackName,
  CasterTracks,
  Birthsign,
  Character,
  CharacterClass,
  ConditionId,
  ConditionRule,
  CurrentResources,
  EncumbranceTierName,
  FatigueBandName,
  FightingStyle,
  InventoryItem,
  KnownSpell,
  Modifier,
  Race,
  RollPart,
  Shout,
  RulesData,
  Skill,
  SkillsData,
  Spell,
  SpellDamage,
  SpellLevel,
  SpellSchool,
  SpellsData,
  Subclass,
  Weapon,
  WeaponsData,
  WithId,
  WeaponPoison,
} from '../../../models';
import { trainingKnownCount } from '../../../rules/alchemy';
import { armorBonus, armorClassParts, totalArmorPoints } from '../../../rules/armor-class';
import { canBeCoated } from '../../../rules/poisons';
import { ammoKind, Strike, strikeOf } from '../../../rules/strikes';
import { critMin, weaponDamage, weaponHitParts, AttackContext } from '../../../rules/attacks';
import { attributeModifier } from '../../../rules/attribute-modifier';
import {
  attributeCheckParts,
  initiativeParts,
  passiveParts,
  RollContext,
  savingThrowParts,
  skillCheckParts,
} from '../../../rules/checks';
import { DamageFormula, formatDamage } from '../../../rules/dice-expression';
import { carryingCapacity, encumbranceTier } from '../../../rules/encumbrance';
import { buildCatalog, CatalogIndex, indexCatalog } from '../../../rules/catalog';
import {
  actProblem,
  activeConditions,
  attackNotes,
  castBlock,
  checkNotes,
  ConditionSource,
  saveAutoFail,
} from '../../../rules/conditions';
import { carriedWeight, equippedEntries, heldShield, wornPieces } from '../../../rules/equipment';
import { fatigueBand, fatigueBandModifier, maxFatigue } from '../../../rules/fatigue';
import { attributesByLevel, finalAttributes } from '../../../rules/final-attributes';
import { magickaByLevel, maxMagicka } from '../../../rules/magicka';
import { healthByLevel } from '../../../rules/max-health';
import { movementWithLoad } from '../../../rules/movement';
import {
  proficiencies,
  Proficiencies,
  ProficiencySources,
  proficiencySources,
} from '../../../rules/proficiencies';
import { schoolAccess, SpellLearner, spellLevelProblem } from '../../../rules/spell-learning';
import { LevelState, levelState } from '../../../rules/levels';
import { proficiencyBonus } from '../../../rules/proficiency';
import { raceModifiers } from '../../../rules/race-modifiers';
import {
  effectiveAttributes,
  fortifiedMax,
  fortifyBonus,
  PoolName,
  Pools,
} from '../../../rules/resources';
import { hitDiceAvailable, parsePowerUses, PowerUses } from '../../../rules/rests';
import { sumParts } from '../../../rules/roll-parts';
import {
  castProblem,
  schoolAttribute,
  spellDamage,
  spellHitParts,
  spellSaveDCParts,
} from '../../../rules/spell-rolls';

/** The rules data the sheet needs, loaded once from public/data/. */
export interface SheetData {
  races: Race[];
  classes: CharacterClass[];
  birthsigns: Birthsign[];
  skills: SkillsData;
  spells: SpellsData;
  weapons: WeaponsData;
  armor: ArmorData;
  rules: RulesData;
  /** classes.json's caster tracks: the highest spell level per class level. */
  casterTracks: CasterTracks;
  /** classes.json shouts (Tongue and Graybeard). */
  shouts: Shout[];
}

/** A school the character is proficient in, and the highest spell level learnable now. */
export interface MagicAccessView {
  school: SpellSchool;
  track: CasterTrackName;
  /** null while the track allows no level yet (e.g. a Minor track before level 3). */
  maxLevel: SpellLevel | null;
  source: string;
}

/** What the player changes while playing (saved on the character). */
export type SheetState = Pick<
  Character,
  | 'resources'
  | 'gold'
  | 'knownSpells'
  | 'attributeDamage'
  | 'effects'
  | 'conditions'
  | 'powerUses'
  | 'notes'
  | 'learnedIngredientEffects'
  | 'weaponPoisons'
>;

export const COLLAPSED_PROBLEM = "Collapsed: you can't act";

export interface AttributeView {
  id: AttributeId;
  name: string;
  abbr: string;
  /** The character's own score (race, birthsign, class), without damage or Fortify. */
  normal: number;
  damage: number;
  fortify: number;
  /** The score used for everything: normal − damage + fortify, 0-30. */
  current: number;
  mod: number;
  check: RollPart[];
  save: RollPart[];
  saveProficient: boolean;
  /** Why this save fails without a roll (Paralyzed, Stunned, Unconscious), or null. */
  saveAutoFail: string | null;
}

/** A passive score: Passive Perception or Bargaining (Basic Rules, Skills). */
export interface PassiveView {
  name: string;
  parts: RollPart[];
  total: number;
}

export interface ConditionView {
  id: ConditionId;
  name: string;
  text: string;
  /** 'player' when added by the player (removable); otherwise what causes it. */
  source: ConditionSource;
}

export interface SkillView {
  skill: Skill;
  abbr: string;
  proficient: boolean;
  expertise: boolean;
  parts: RollPart[];
  bonus: number;
}

export interface PoolView {
  current: number;
  max: number;
  /** The maximum without Fortify effects. */
  baseMax: number;
  fortify: number;
}

export interface AttackView {
  itemId: string;
  weapon: Weapon;
  /** An enchanted weapon's enchantment text (the player applies it). */
  enchantment: string | null;
  /** A Strikes enchantment: spent and rolled automatically with "Roll damage". */
  strike: Strike | null;
  /** Bows shoot Arrows, crossbows Bolts (enchanted ones can be picked); null otherwise. */
  ammoKind: 'Arrow' | 'Bolt' | null;
  /** Melee weapons can be coated with a poison. */
  coatable: boolean;
  /** The poison on it, spent on the next hit. */
  poison: WeaponPoison | null;
  hitParts: RollPart[];
  hitBonus: number;
  damage: DamageFormula;
  damageText: string;
  critMin: number;
}

export interface SpellDamageView {
  damage: SpellDamage;
  formula: DamageFormula;
  text: string;
}

export interface SpellView {
  spell: Spell;
  known: KnownSpell;
  proficient: boolean;
  hitParts: RollPart[] | null;
  hitBonus: number | null;
  saveDC: number | null;
  saveDCParts: RollPart[] | null;
  damage: SpellDamageView[];
  /** Magicka the Cast button spends (0 for the Spell Mastery Apprentice spell). */
  cost: number;
  /**
   * Wizard Spell Mastery: 'free' (the Apprentice spell, never costs magicka) or 'shortRest'
   * (the Journeyman spell: free once per short rest, `freeCast`).
   */
  mastery: 'free' | 'shortRest' | null;
  /** Spell Mastery's free Journeyman cast; null when it doesn't apply. */
  freeCast: { available: boolean; problem: string | null } | null;
  /** Above what the character can learn at this level ("Too high for your level"). */
  tooHigh: string | null;
  /** Why Cast is disabled; null when it can be cast. */
  castProblem: string | null;
}

/** powerUses key of Spell Mastery's free Journeyman cast (reset by short and long rests). */
export const SPELL_MASTERY_KEY = 'feature:spell-mastery';

/** A shout the character knows (Tongue, Graybeard). */
export interface ShoutView {
  shout: Shout;
}

export interface PowerView {
  /** Key in Character.powerUses: "race:<name>" or "birthsign:<name>". */
  key: string;
  source: 'race' | 'birthsign';
  name: string;
  text: string;
  /** null when the text gives no limit we can track. */
  uses: PowerUses | null;
  used: number;
}

export interface FeatureView {
  source: string;
  name: string;
  text: string;
  level?: number;
  /** The picks made for it ("Destruction"; "Lore, Sneak"), if any. */
  picks?: string[];
}

export interface SheetView {
  race: Race;
  cls: CharacterClass;
  birthsign: Birthsign;
  subclass: Subclass | null;
  /** Everything the level history adds up to (rules/levels.ts). */
  levels: LevelState;
  /**
   * What each level adds to max health (index 0 = level 1), with the Endurance mod the
   * character had at that level.
   */
  healthByLevel: number[];
  /**
   * What each level adds to base magicka, before percentages (index 0 = level 1): level 1
   * Int + Int mod, later levels half Int + Int mod, with the Int of that level. Without the
   * per-level class bonus (Arcane Devotion: `levels.magickaPerLevel` × level).
   */
  magickaByLevel: number[];
  shouts: ShoutView[];
  sexLabel: string;
  level: number;
  proficiencyBonus: number;
  movement: number;
  modifiers: Modifier[];
  attributes: AttributeView[];
  mods: Record<AttributeId, number>;
  pools: Record<PoolName, PoolView>;
  fatigueBand: FatigueBandName;
  fatigueMod: number | null;
  encumbrance: {
    weight: number;
    capacity: number;
    tier: EncumbranceTierName;
    effects: string;
  };
  ac: {
    total: number;
    parts: RollPart[];
    /** Each worn piece (pairs listed per piece), its armor points, the total and the bonus. */
    pieces: { name: string; points: number }[];
    armorPoints: number;
    armorBonus: number;
  };
  /** Alchemy: proficiency, how many effects of each ingredient training shows, the check. */
  alchemy: { proficient: boolean; knownCount: number; checkParts: RollPart[] };
  initiative: { parts: RollPart[]; bonus: number };
  skills: SkillView[];
  passives: PassiveView[];
  /** What the character is proficient in (class, subclass from level 3, racial Block). */
  proficiencies: Proficiencies;
  /** The same, with where each one comes from (the Proficiencies block). */
  proficiencySources: ProficiencySources;
  /** Proficient schools with their caster track; any other school is Novice only. */
  magicAccess: MagicAccessView[];
  attacks: AttackView[];
  spells: SpellView[];
  powers: PowerView[];
  features: FeatureView[];
  hitDice: { die: string; available: number; total: number };
  /**
   * Why attacks, casting, checks, powers and items can't be used (Collapsed, Stunned,
   * Paralyzed, Unconscious); null when they can.
   */
  actProblem: string | null;
  conditions: ConditionView[];
  /** Every condition of the rules (Basic Rules p. 11), for adding one. */
  conditionRules: ConditionRule[];
  /** Reminders shown with attack rolls and checks (disadvantage, advantage). */
  attackNotes: string[];
  checkNotes: string[];
}

/** The current pools: saved values, or the maximums when `resources` is null (full). */
export function currentPools(resources: CurrentResources | null, max: Pools): Pools {
  if (!resources) return { ...max };
  return {
    health: Math.min(resources.health, max.health),
    magicka: Math.min(resources.magicka, max.magicka),
    fatigue: Math.min(resources.fatigue, max.fatigue),
  };
}

/** The catalog of the plain weapons and armor (without items.json). */
export function baseCatalog(data: SheetData): CatalogIndex {
  return indexCatalog(buildCatalog(data.weapons, data.armor, null));
}

/**
 * Works out the whole sheet. Throws if the character refers to rules data that is missing.
 * Items resolve through `catalog` (by default the plain weapons and armor only).
 */
export function deriveSheet(
  character: Character,
  state: SheetState,
  items: readonly WithId<InventoryItem>[],
  data: SheetData,
  catalog: CatalogIndex = baseCatalog(data),
): SheetView {
  const race = data.races.find((r) => r.id === character.raceId);
  const cls = data.classes.find((c) => c.id === character.classId);
  const birthsign = data.birthsigns.find((b) => b.id === character.birthsignId);
  if (!race || !cls || !birthsign) throw new Error('The character refers to unknown rules data');
  const level = character.level;
  const levels = levelState(cls, character.levelHistory, level);
  const subclass = levels.subclass;

  const modifiers = [...raceModifiers(race, character.sex), ...birthsign.modifiers];
  const base = Object.fromEntries(
    Object.entries(character.baseAttributes).map(([id, roll]) => [id, roll.value]),
  ) as Record<AttributeId, number>;
  const normal = finalAttributes(
    base,
    modifiers,
    cls.favoredAttributes,
    levels.improvements,
    level,
  );
  const current = effectiveAttributes(normal, state.attributeDamage, state.effects);
  const mods = Object.fromEntries(
    (Object.keys(current) as AttributeId[]).map((a) => [a, attributeModifier(current[a])]),
  ) as Record<AttributeId, number>;

  const prof = proficiencyBonus(level);
  const profInput = {
    cls,
    subclass,
    level,
    chosenSkills: character.chosenSkillProficiencies,
    expertiseSkills: character.expertiseSkillIds,
    modifiers,
    raceName: race.name,
    tales: levels.tales,
    featureExpertise: levels.featureExpertise,
  };
  const profs = proficiencies(profInput);
  const profSources = proficiencySources(profInput);
  const levelNames = data.spells.levels;
  const learner: SpellLearner = {
    cls,
    subclass,
    level,
    knownSpellIds: [],
    learnedSchools: levels.learnedSchools,
    tales: levels.tales,
    casterTracks: data.casterTracks,
  };
  const accessSource = (school: SpellSchool, via: string): string => {
    if (via === 'subclass' && subclass) return `${subclass.name} (subclass)`;
    if (via === 'tale') {
      const tale = levels.tales.find((t) => t.grants?.schools?.includes(school));
      return tale ? `${tale.name} (tale)` : 'Tale';
    }
    if (via === 'learned') return `Learned (${cls.name}), no proficiency bonus`;
    return `${cls.name} (class)`;
  };
  const magicAccess: MagicAccessView[] = [...schoolAccess(learner).entries()].map(
    ([school, access]) => ({
      school,
      track: access.track,
      maxLevel: access.maxRank > 0 ? (levelNames[access.maxRank - 1] ?? null) : null,
      source: accessSource(school, access.via),
    }),
  );

  // Pools: base maximums from the rules, then Fortify effects on top. Every level adds to
  // health and magicka with the score of that level (an ASI counts from the level it's
  // taken, never before). Current damage, Drain and Fortify on an attribute recalculate the
  // derived pools (Spellbook, Damage/Drain Attribute), so they shift every level's score by
  // the same amount (attributeDamage and Fortify, as in effectiveAttribute).
  const byLevel = attributesByLevel(
    base,
    modifiers,
    cls.favoredAttributes,
    levels.improvements,
    level,
  ).map((scores) => effectiveAttributes(scores, state.attributeDamage, state.effects));
  const healthLevels = healthByLevel(
    cls.hitDie,
    byLevel.map((s) => attributeModifier(s.endurance)),
    attributeModifier(byLevel[0].strength),
    levels.healthRolls,
  );
  const magickaLevels = magickaByLevel(byLevel.map((s) => s.intelligence));
  const baseMax: Pools = {
    health: healthLevels.reduce((a, b) => a + b, 0),
    magicka: maxMagicka(
      magickaLevels.reduce((a, b) => a + b, 0) + levels.magickaPerLevel * level,
      modifiers,
    ),
    fatigue: maxFatigue(mods.strength, mods.endurance, mods.agility, mods.willpower),
  };
  const max: Pools = {
    health: fortifiedMax(baseMax.health, state.effects, 'health'),
    magicka: fortifiedMax(baseMax.magicka, state.effects, 'magicka'),
    fatigue: fortifiedMax(baseMax.fatigue, state.effects, 'fatigue'),
  };
  const now = currentPools(state.resources, max);
  const pool = (p: PoolName): PoolView => ({
    current: now[p],
    max: max[p],
    baseMax: baseMax[p],
    fortify: fortifyBonus(state.effects, p),
  });

  const band = fatigueBand(now.fatigue, max.fatigue);
  const fatigueMod = fatigueBandModifier(band);

  const active = activeConditions(state.conditions, now);
  const conditionIds = active.map((c) => c.id);
  const conditionRules = data.rules.conditions;
  const cantAct = actProblem(conditionIds, conditionRules);
  const silenced = castBlock(conditionIds, conditionRules);

  const weight = carriedWeight(items, catalog);
  const capacity = carryingCapacity(current.strength);
  const tier = encumbranceTier(weight, capacity);

  const ctx: RollContext = {
    mods,
    proficiencyBonus: prof,
    fatigueMod,
    encumbrance: tier,
    modifiers,
  };

  const attributes = data.skills.attributes.map((info): AttributeView => {
    const saveProficient = profs.saves.includes(info.id);
    return {
      id: info.id,
      name: info.name,
      abbr: info.abbr,
      normal: normal[info.id],
      damage: state.attributeDamage[info.id] ?? 0,
      fortify: fortifyBonus(state.effects, info.id),
      current: current[info.id],
      mod: mods[info.id],
      check: attributeCheckParts(info.id, ctx),
      save: savingThrowParts(info.id, ctx, saveProficient),
      saveProficient,
      saveAutoFail: saveAutoFail(conditionIds, info.id, conditionRules),
    };
  });

  const trainingOf = (skill: Skill) => {
    const expertise = profs.expertise.has(skill.id);
    return { proficient: expertise || profs.skills.has(skill.id), expertise };
  };
  const skills = data.skills.skills.map((skill): SkillView => {
    const training = trainingOf(skill);
    const parts = skillCheckParts(skill, ctx, training);
    return { skill, abbr: parts[0].label, ...training, parts, bonus: sumParts(parts) };
  });

  const alchemySkill = skills.find((s) => s.skill.id === 'alchemy');

  const passives = (
    [
      ['Passive Perception', 'perception'],
      ['Bargaining', 'mercantile'],
    ] as const
  ).flatMap(([name, id]): PassiveView[] => {
    const skill = data.skills.skills.find((s) => s.id === id);
    if (!skill) return [];
    const parts = passiveParts(skill, ctx, trainingOf(skill));
    return [{ name, parts, total: sumParts(parts) }];
  });

  const fightingStyle: FightingStyle | undefined =
    cls.levelOneChoice?.kind === 'fightingStyle'
      ? cls.levelOneChoice.options.find((s) => s.name === character.fightingStyle)
      : undefined;
  // Gear the character can't use (class proficiencies) is ignored, even if equipped.
  const shield = heldShield(items, catalog, profs);
  const worn = wornPieces(items, catalog, profs);
  const wornPoints = totalArmorPoints(worn);
  const acParts = armorClassParts({
    pieces: worn,
    attributeMods: mods,
    shieldAc: shield?.shield?.ac ?? 0,
    modifiers,
    encumbrance: tier,
    unarmoredDefense: cls.unarmoredDefense,
    fightingStyle,
    effects: fortifyBonus(state.effects, 'armorClass'),
  });

  const warwyrd =
    birthsign.modifiers.some((m) => m.type === 'meleeHitBonus') && character.birthsignRoll
      ? character.birthsignRoll.value
      : null;
  const attackCtx: AttackContext = {
    ...ctx,
    weaponProficiencies: profs.weapons,
    warwyrd,
  };
  // Enchanted weapons attack with their base weapon's stats (the catalog fills them in).
  const attacks = equippedEntries(items, catalog, profs).flatMap(
    ({ item, entry }): AttackView[] => {
      const weapon = entry.weapon;
      if (!weapon) return [];
      const hitParts = weaponHitParts(weapon, attackCtx);
      const damage = weaponDamage(weapon, mods);
      return [
        {
          itemId: item.id,
          weapon,
          enchantment: entry.enchantment?.text ?? null,
          strike: strikeOf(entry),
          ammoKind: ammoKind(weapon),
          coatable: canBeCoated(weapon, entry.category),
          poison: state.weaponPoisons[item.id] ?? null,
          hitParts,
          hitBonus: sumParts(hitParts),
          damage,
          damageText: formatDamage(damage),
          critMin: critMin(weapon),
        },
      ];
    },
  );

  const freeCastUsed = (state.powerUses[SPELL_MASTERY_KEY] ?? 0) > 0;
  const spells = state.knownSpells.flatMap((known): SpellView[] => {
    const spell = data.spells.spells.find((s) => s.id === known.spellId);
    if (!spell) return [];
    const attribute = schoolAttribute(spell, data.spells.schools);
    const proficient = profs.schools.includes(spell.school);
    const extras = {
      expertise: profs.expertise.has(spell.school.toLowerCase()),
      focus: levels.schoolFocus[spell.school] ?? 0,
    };
    const hitParts = spell.attack ? spellHitParts(spell, attribute, ctx, proficient, extras) : null;
    const dcParts = spell.save
      ? spellSaveDCParts(attribute, mods[attribute], prof, proficient, extras)
      : null;
    const tooHigh = spellLevelProblem(spell, learner);
    const mastered = levels.spellMastery.includes(spell.id) && !tooHigh;
    const mastery = mastered ? (spell.levelRank <= 2 ? 'free' : 'shortRest') : null;
    const cost = mastery === 'free' ? 0 : spell.magicka;
    // Collapsed keeps its own message; then other conditions; then the level.
    const blocked =
      band === 'Collapsed'
        ? castProblem(now.magicka, 0, band)
        : (cantAct ?? silenced ?? (tooHigh ? `Too high for your level: ${tooHigh}` : null));
    return [
      {
        spell,
        known,
        proficient,
        hitParts,
        hitBonus: hitParts ? sumParts(hitParts) : null,
        saveDCParts: dcParts,
        saveDC: dcParts ? sumParts(dcParts) : null,
        damage: spell.damage.map((d) => {
          const formula = spellDamage(d);
          return { damage: d, formula, text: formatDamage(formula) };
        }),
        cost,
        mastery,
        freeCast:
          mastery === 'shortRest'
            ? {
                available: !freeCastUsed && !blocked,
                problem:
                  blocked ?? (freeCastUsed ? 'Used: free again after a short or long rest' : null),
              }
            : null,
        tooHigh,
        // Then the magicka cost.
        castProblem: blocked ?? castProblem(now.magicka, cost, band),
      },
    ];
  });

  const powers: PowerView[] = [
    ...race.traits
      .filter((t) => t.kind === 'power')
      .map((t) => ({ source: 'race' as const, name: t.name, text: t.text, usesText: t.uses })),
    ...birthsign.features
      .filter((f) => f.kind === 'power')
      .map((f) => ({ source: 'birthsign' as const, name: f.name, text: f.text, usesText: f.uses })),
  ].map((p) => {
    const key = `${p.source}:${p.name}`;
    return {
      key,
      source: p.source,
      name: p.name,
      text: p.text,
      uses: parsePowerUses(p.usesText),
      used: state.powerUses[key] ?? 0,
    };
  });

  const labelOf = (id: string): string =>
    data.skills.skills.find((s) => s.id === id)?.name ??
    data.spells.spells.find((s) => s.id === id)?.name ??
    data.shouts.find((s) => s.id === id)?.name ??
    id;
  const picksText = (featureLevel: number, name: string): string[] =>
    levels.picks
      .filter((p) => p.feature.level === featureLevel && p.feature.feature.name === name)
      .flatMap((p) => (p.values.length ? [p.values.map(labelOf).join(', ')] : []));
  const features: FeatureView[] = [
    ...race.traits
      .filter((t) => t.kind !== 'power')
      .map((t) => ({ source: race.name, name: t.name, text: t.text })),
    ...birthsign.features
      .filter((f) => f.kind !== 'power')
      .map((f) => ({ source: birthsign.name, name: f.name, text: f.text })),
    ...levels.features.map((g) => ({
      source: g.owner,
      name: g.feature.name,
      text: g.feature.text,
      level: g.level,
      picks: picksText(g.level, g.feature.name),
    })),
  ];
  const shouts: ShoutView[] = levels.shouts.flatMap((id) => {
    const shout = data.shouts.find((s) => s.id === id);
    return shout ? [{ shout }] : [];
  });

  const initiative = initiativeParts(mods.agility);
  return {
    race,
    cls,
    birthsign,
    subclass,
    levels,
    healthByLevel: healthLevels,
    magickaByLevel: magickaLevels,
    shouts,
    sexLabel: character.sex === 'male' ? 'Male' : 'Female',
    level,
    proficiencyBonus: prof,
    movement: movementWithLoad(mods.speed, tier),
    modifiers,
    attributes,
    mods,
    pools: { health: pool('health'), magicka: pool('magicka'), fatigue: pool('fatigue') },
    fatigueBand: band,
    fatigueMod,
    encumbrance: {
      weight,
      capacity,
      tier,
      effects: data.rules.encumbrance.find((e) => e.tier === tier)?.effects ?? '',
    },
    ac: {
      total: sumParts(acParts),
      parts: acParts,
      pieces: worn.map((p) => ({ name: p.name ?? p.slot, points: p.armorPoints })),
      armorPoints: wornPoints,
      armorBonus: armorBonus(wornPoints),
    },
    alchemy: {
      proficient: alchemySkill?.proficient ?? false,
      knownCount: trainingKnownCount(alchemySkill?.proficient ?? false, level),
      checkParts: alchemySkill?.parts ?? [],
    },
    initiative: { parts: initiative, bonus: sumParts(initiative) },
    skills,
    passives,
    proficiencies: profs,
    proficiencySources: profSources,
    magicAccess,
    attacks,
    spells,
    powers,
    features,
    hitDice: {
      die: cls.hitDie,
      available: hitDiceAvailable(level, state.resources?.hitDiceSpent ?? 0),
      total: level,
    },
    actProblem: cantAct,
    conditions: active.map((c) => {
      const rule = conditionRules.find((r) => r.id === c.id);
      return { id: c.id, name: rule?.name ?? c.id, text: rule?.text ?? '', source: c.source };
    }),
    conditionRules,
    attackNotes: attackNotes(conditionIds),
    checkNotes: checkNotes(conditionIds),
  };
}
