import {
  AttributeId,
  FatigueBandName,
  RollPart,
  Spell,
  SpellDamage,
  SpellSchoolInfo,
} from '../models';
import { fatiguePart, racialSkillBonus, RollContext } from './checks';
import { DamageFormula, parseDice } from './dice-expression';
import { ATTRIBUTE_ABBR, withoutZeros } from './roll-parts';

/** The attribute of a spell's school (spells.json schools: Destruction → Willpower...). */
export function schoolAttribute(spell: Spell, schools: readonly SpellSchoolInfo[]): AttributeId {
  const school = schools.find((s) => s.name === spell.school);
  if (!school) throw new Error(`Unknown school ${spell.school}`);
  return school.attribute;
}

/**
 * What else a school adds to spell hit rolls and Save DCs: expertise in the school doubles
 * the proficiency bonus (Classes, "How classes work": "For a magic school it applies to the
 * hit roll and your Spell Save DC"), and the Mage's School Focus adds +1 (+2 when raised).
 */
export interface SchoolExtras {
  expertise?: boolean;
  focus?: number;
  /** Class feature bonuses to the Save DC (Enchanting Voice +1 to Illusion). */
  dcExtra?: readonly RollPart[];
  /** Bonuses to every attack roll (Fury -2). */
  hitExtra?: readonly RollPart[];
}

/** The proficiency part: Prof, doubled as "Expertise", or 0 when not proficient. */
function profPart(proficient: boolean, prof: number, extras: SchoolExtras): RollPart {
  if (!proficient) return { label: 'Prof', value: 0 };
  return extras.expertise
    ? { label: 'Expertise', value: prof * 2 }
    : { label: 'Prof', value: prof };
}

/**
 * Spell hit roll: d20 + the school's attribute mod + proficiency bonus (if proficient in
 * the school; doubled with expertise) + School Focus + fatigue band mod + racial school bonus
 * (Basic Rules, Spell Casting).
 */
export function spellHitParts(
  spell: Spell,
  attribute: AttributeId,
  ctx: RollContext,
  proficient: boolean,
  extras: SchoolExtras = {},
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: abbr, value: ctx.mods[attribute] },
      profPart(proficient, ctx.proficiencyBonus, extras),
      { label: 'School Focus', value: extras.focus ?? 0 },
      { label: 'Racial', value: racialSkillBonus(ctx.modifiers, spell.school) },
      ...(extras.hitExtra ?? []),
      fatiguePart(ctx.fatigueMod),
    ],
    [abbr],
  );
}

/** Whether the caster's Spell Save DC matters: a save, or Lock ("... is the lock level"). */
export function usesSaveDC(spell: Pick<Spell, 'id' | 'save'>): boolean {
  return spell.save !== null || spell.id === 'lock';
}

/**
 * Spell Save DC = 8 + proficiency bonus (if proficient in the school; doubled with expertise)
 * + the school's attribute mod + School Focus (Basic Rules, Spell Casting). Racial school
 * bonuses go to the hit roll only.
 */
export function spellSaveDCParts(
  attribute: AttributeId,
  attributeMod: number,
  proficiencyBonus: number,
  proficient: boolean,
  extras: SchoolExtras = {},
): RollPart[] {
  const abbr = ATTRIBUTE_ABBR[attribute];
  return withoutZeros(
    [
      { label: 'Base', value: 8 },
      profPart(proficient, proficiencyBonus, extras),
      { label: abbr, value: attributeMod },
      { label: 'School Focus', value: extras.focus ?? 0 },
      ...(extras.dcExtra ?? []),
    ],
    ['Base', abbr],
  );
}

/** A spell's damage roll: its dice as written, no attribute mod. */
export function spellDamage(damage: SpellDamage): DamageFormula {
  return { dice: parseDice(damage.dice), parts: [], minimum: damage.minimum };
}

/** The spells that restore Health, and those that fortify it with temporary points. */
const HEALING_SPELLS = [
  'heal-companion',
  'balynas-soothing-balm',
  'mothers-kiss',
  'hearth-heal',
  'regenerate',
];
const TEMP_HEALTH_SPELLS = ['vitality', 'blood-gift', 'daedric-health'];

/** A spell's healing roll: its dice, for Health or temporary Health; null when it gives none. */
export interface SpellHealing {
  formula: DamageFormula;
  temporary: boolean;
  /** Whether the caster can be the one healed (Heal Companion only works on others). */
  self: boolean;
}

export function spellHealing(
  spell: Pick<Spell, 'id' | 'magnitude' | 'target'>,
): SpellHealing | null {
  const temporary = TEMP_HEALTH_SPELLS.includes(spell.id);
  if (!temporary && !HEALING_SPELLS.includes(spell.id)) return null;
  if (!spell.magnitude || !('dice' in spell.magnitude)) return null;
  return {
    formula: { dice: parseDice(spell.magnitude.dice), parts: [] },
    temporary,
    self: spell.target !== 'other',
  };
}

/**
 * Why a spell can't be cast now, or null if it can. A collapsed character can't cast at
 * all (Basic Rules, Spell Casting); otherwise the cost must be paid in full.
 */
export function castProblem(
  currentMagicka: number,
  cost: number,
  band: FatigueBandName,
): string | null {
  if (band === 'Collapsed') return "Collapsed: you can't cast";
  if (currentMagicka < cost)
    return `Not enough magicka (needs ${cost}, you have ${currentMagicka})`;
  return null;
}
