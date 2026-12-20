/**
 * The rolls printed in a Bestiary stat block, read from its text, pure. The Bestiary (p. 6):
 * "a creature casts the listed spells as described in the Spellbook, paying the listed
 * magicka and using the hit bonus and DC shown", so every number comes from the block:
 * "Melee attack: +4 to hit, reach 5 ft. Hit: 6 (1d6 + 2) frost damage", "ranged spell attack
 * +4, range 120 ft. Hit: 1d10 fire damage", "DC 14 Agility saving throw for half". Its
 * proficiency bonus "follows the character table".
 */
import { AttributeId, RollPart } from '../models';
import { attributeModifier } from './attribute-modifier';
import { DAMAGE_TYPES, DamageType } from './defenses';
import { DiceExpression, parseDice } from './dice-expression';

export interface ParsedHit {
  bonus: number;
  /** "Melee attack", "Ranged spell attack"... as the block writes it, capitalised. */
  label: string;
}

export interface ParsedSave {
  dc: number;
  attribute: AttributeId;
  /** "for half": a success still takes half. */
  half: boolean;
}

export interface ParsedDamage {
  /** "1d6+2" (parseDice form). */
  dice: string;
  /** The average the block prints, if any ("6 (1d6 + 2)"). */
  average: number | null;
  /** Null: the block doesn't say ("Hit: 2d8 damage"). */
  type: DamageType | null;
}

export interface ParsedRolls {
  hit: ParsedHit | null;
  save: ParsedSave | null;
  damage: ParsedDamage[];
  /** "Regains 7 (2d6) Health", "Regain 1d12 Health". */
  healing: string | null;
  /** Any other dice: "1d4 rounds", "1d4 Kwama Workers". */
  other: { dice: string; label: string }[];
}

const ATTRIBUTES: Record<string, AttributeId> = {
  strength: 'strength',
  intelligence: 'intelligence',
  willpower: 'willpower',
  agility: 'agility',
  speed: 'speed',
  endurance: 'endurance',
  personality: 'personality',
  luck: 'luck',
};

const DICE = String.raw`\d+d\d+(?:\s*[+\-]\s*\d+)?`;
const HIT = /\b((?:(?:melee|ranged)(?: or ranged)? )?(?:spell |weapon )?attack):? ([+-]\d+)/i;
const DAMAGE = new RegExp(
  String.raw`(?:(\d+) \()?(${DICE})\)?\s+(?:(${DAMAGE_TYPES.join('|')}) )?damage`,
  'gi',
);
const HEALING = new RegExp(String.raw`\b(?:regains?|heals?) (?:\d+ \()?(${DICE})\)? Health`, 'i');
const SAVE = /\bDC (\d+) (\w+) sav(?:ing throw|e)/i;
const ANY_DICE = new RegExp(String.raw`(${DICE})\)?\s*([^.,;:()]*)`, 'gi');

/** The minus sign the book prints ("1d4−1") as a hyphen. */
function plain(text: string): string {
  return text.replace(/\u2212/g, '-');
}

function diceOf(text: string): string {
  return text.replace(/\s+/g, '');
}

/** Reads the rolls in one action, reaction or spell text. */
export function parseRollText(raw: string): ParsedRolls {
  const text = plain(raw);
  const hit = HIT.exec(text);
  const save = SAVE.exec(text);
  const attribute = save ? ATTRIBUTES[save[2].toLowerCase()] : undefined;
  const used: string[] = [];
  const damage = [...text.matchAll(DAMAGE)].map((m) => {
    used.push(m[2]);
    return {
      dice: diceOf(m[2]),
      average: m[1] ? Number(m[1]) : null,
      type: (m[3]?.toLowerCase() as DamageType | undefined) ?? null,
    };
  });
  const heal = HEALING.exec(text);
  if (heal) used.push(heal[1]);
  const other = [...text.matchAll(ANY_DICE)]
    .filter((m) => !used.includes(m[1]))
    .map((m) => ({
      dice: diceOf(m[1]),
      label: m[2].trim().split(/\s+/).slice(0, 3).join(' '),
    }));
  return {
    hit: hit ? { bonus: Number(hit[2]), label: hit[1][0].toUpperCase() + hit[1].slice(1) } : null,
    save:
      save && attribute
        ? { dc: Number(save[1]), attribute, half: /\bfor half\b|half on a success/i.test(text) }
        : null,
    damage,
    healing: heal ? diceOf(heal[1]) : null,
    other,
  };
}

/** Whether the text has anything to roll. */
export function hasRolls(parsed: ParsedRolls): boolean {
  return !!(
    parsed.hit ||
    parsed.save ||
    parsed.damage.length ||
    parsed.healing ||
    parsed.other.length
  );
}

/** The dice of a parsed expression (throws on anything that isn't one). */
export function diceExpression(dice: string): DiceExpression {
  return parseDice(dice);
}

/** "Willpower +3, Endurance +6" → { willpower: 3, endurance: 6 }. */
export function listedSaves(text: string | null): Partial<Record<AttributeId, number>> {
  const result: Partial<Record<AttributeId, number>> = {};
  for (const m of plain(text ?? '').matchAll(/(\w+) ([+-]\d+)/g)) {
    const id = ATTRIBUTES[m[1].toLowerCase()];
    if (id) result[id] = Number(m[2]);
  }
  return result;
}

/** "Sneak +4, Lore +13" → [{ name: 'Sneak', bonus: 4 }, ...]. */
export function listedSkills(text: string | null): { name: string; bonus: number }[] {
  return [...plain(text ?? '').matchAll(/([A-Z][\w' -]*?) ([+-]\d+)/g)].map((m) => ({
    name: m[1].trim(),
    bonus: Number(m[2]),
  }));
}

export const ATTRIBUTE_SHORT: Record<AttributeId, string> = {
  strength: 'Str',
  intelligence: 'Int',
  willpower: 'Wil',
  agility: 'Agi',
  speed: 'Spd',
  endurance: 'End',
  personality: 'Per',
  luck: 'Lck',
};

/** The parts of an enemy's attribute check: d20 + the attribute mod. */
export function enemyCheckParts(attribute: AttributeId, score: number): RollPart[] {
  return [{ label: ATTRIBUTE_SHORT[attribute], value: attributeModifier(score) }];
}

/** A save: the bonus the block lists for it, otherwise the attribute mod. */
export function enemySaveParts(
  attribute: AttributeId,
  score: number,
  saves: string | null,
): RollPart[] {
  const listed = listedSaves(saves)[attribute];
  return listed === undefined
    ? enemyCheckParts(attribute, score)
    : [{ label: `${ATTRIBUTE_SHORT[attribute]} save`, value: listed }];
}

/** A skill check at the bonus the block lists. */
export function enemySkillParts(skill: { name: string; bonus: number }): RollPart[] {
  return [{ label: skill.name, value: skill.bonus }];
}

/** An attack at the block's hit bonus. */
export function enemyHitParts(hit: ParsedHit): RollPart[] {
  return [{ label: 'To hit', value: hit.bonus }];
}

/**
 * Sentences of the traits that give the enemy advantage or disadvantage on something
 * ("Advantage on saving throws against spells"): the DM's one-click hints on its rolls.
 */
export function modeTraits(
  traits: readonly { name: string; text: string }[],
): { mode: 'advantage' | 'disadvantage'; source: string; situation: string }[] {
  const result: { mode: 'advantage' | 'disadvantage'; source: string; situation: string }[] = [];
  for (const t of traits) {
    for (const sentence of t.text.split(/(?<=\.)\s+/)) {
      const m = /\b(?:has |have |with |gains? )?(advantage|disadvantage) on ([^.;]+)/i.exec(
        sentence,
      );
      if (!m || /against (it|you|him|her)\b|attacks against/i.test(sentence)) continue;
      // Initiative is rolled when the enemy is added (creature-initiative.ts).
      if (/initiative/i.test(m[2])) continue;
      result.push({
        mode: m[1].toLowerCase() as 'advantage' | 'disadvantage',
        source: t.name,
        situation: `on ${m[2].trim()}`,
      });
    }
  }
  return result;
}
