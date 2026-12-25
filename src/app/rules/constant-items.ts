/**
 * Constant enchantments (Armory): what a worn or held item changes on the sheet, from the
 * structured `effects` in items.json, or from the bound spells of a homemade item. Pure.
 *
 * Each item becomes ordinary inputs of the existing rules, labelled with its name: Fortify and
 * Feather effects (attributes, maximums, carrying capacity) and feature modifiers (AC, to hit,
 * skills, advantage on saves). Different items add up (Armory). Effects the sheet can't carry
 * out are `text`: the sheet shows them and the player applies them.
 */
import {
  AttributeId,
  FeatureModifier,
  FortifyTarget,
  ItemEffect,
  PlayEffect,
  RollPart,
  Spell,
} from '../models';
import type { GearInUse } from './bound';
import type { CatalogEnchantment } from './catalog';
import { SPELL_DEFENSES } from './defenses';
import { parseDice } from './dice-expression';
import { ActiveFeature, AppliedModifier } from './features';
import { fortifyBonus } from './resources';

/** An item in use with a Constant enchantment. */
export interface WornItem {
  itemId: string;
  name: string;
  enchantment: CatalogEnchantment;
  /** The weapon can be held in one hand (Skull Crusher). */
  oneHanded: boolean;
}

const KEY = 'item:';
/** The effects this file adds, told apart from the play state's own. */
export const isItemEffect = (e: PlayEffect): boolean => e.id.startsWith(KEY);

export function wornItems(gear: readonly GearInUse[]): WornItem[] {
  return gear.flatMap(({ item, entry }) =>
    entry.enchantment?.kind === 'constant'
      ? [
          {
            itemId: item.id,
            name: entry.name,
            enchantment: entry.enchantment,
            oneHanded: entry.weapon?.hands === 1,
          },
        ]
      : [],
  );
}

/**
 * Attributes, maximums and carrying capacity, as effects. `others` are the effects already on
 * the character: "your Speed becomes 30" is whatever is missing (or too much) to 30.
 */
export function itemPlayEffects(
  worn: readonly WornItem[],
  normal: Record<AttributeId, number>,
  damage: Partial<Record<AttributeId, number>>,
  others: readonly PlayEffect[],
): PlayEffect[] {
  const out: PlayEffect[] = [];
  const add = (item: WornItem, target: FortifyTarget, amount: number) =>
    out.push({ id: `${KEY}${item.itemId}#${out.length}`, source: item.name, target, amount });
  const each = (run: (item: WornItem, effect: ItemEffect) => void) =>
    worn.forEach((item) => item.enchantment.effects.forEach((e) => run(item, e)));
  each((item, e) => {
    if (e.type === 'attribute') add(item, e.attribute, e.amount);
    if (e.type === 'pool') add(item, e.pool, e.amount);
    if (e.type === 'capacity') {
      out.push({
        id: `${KEY}${item.itemId}#${out.length}`,
        source: item.name,
        target: 'carry',
        kind: 'feather',
        amount: e.amount,
        duration: null,
      });
    }
  });
  each((item, e) => {
    if (e.type !== 'setAttribute') return;
    const a = e.attribute;
    const now = normal[a] - (damage[a] ?? 0) + fortifyBonus([...others, ...out], a);
    if (e.value !== now) add(item, a, e.value - now);
  });
  return out;
}

/** AC, to hit, skills and advantage on saves, as modifiers of the feature engine. */
export function itemModifiers(worn: readonly WornItem[]): AppliedModifier[] {
  return worn.flatMap((item) => {
    const modifiers = item.enchantment.effects.flatMap((e): FeatureModifier[] => {
      switch (e.type) {
        case 'ac':
          return [{ type: 'ac', value: e.amount }];
        case 'hit':
          if (e.with === 'this') return [];
          return e.with === 'all'
            ? [{ type: 'attackBonus', value: e.amount }]
            : [{ type: 'hit', value: e.amount, weapons: { skills: [e.with] } }];
        case 'skill':
          return [{ type: 'skillBonus', skill: e.skill, value: e.amount }];
        case 'saveAdvantage':
          return [
            {
              type: 'rollMode',
              on: 'save',
              mode: 'advantage',
              situation: `against ${e.against}`,
            },
          ];
        default:
          return [];
      }
    });
    const feature: ActiveFeature = {
      key: `${KEY}${item.itemId}`,
      id: `${KEY}${item.itemId}`,
      name: item.name,
      text: item.enchantment.text,
      source: 'Worn',
      origin: 'item',
      level: null,
      effect: { kind: 'passive', modifiers },
    };
    return modifiers.map((modifier) => ({ modifier, feature, choice: null }));
  });
}

/** Fatigue regained each turn (Ring of Azura), one part per item. */
export function itemRegenParts(worn: readonly WornItem[]): RollPart[] {
  return worn.flatMap((item) =>
    item.enchantment.effects.flatMap((e) =>
      e.type === 'fatigueRegen' ? [{ label: item.name, value: e.amount }] : [],
    ),
  );
}

/** What the weapon adds to its own hit rolls (Sunder +3). */
export function ownHitParts(worn: readonly WornItem[], itemId: string): RollPart[] {
  const item = worn.find((w) => w.itemId === itemId);
  return (item?.enchantment.effects ?? []).flatMap((e) =>
    e.type === 'hit' && e.with === 'this' ? [{ label: item!.name, value: e.amount }] : [],
  );
}

/** Advantage on saves against any spell, or against magic itself; not one element's spells. */
const AGAINST_SPELLS =
  /^against (?:magical effects that aren't fire, frost, shock or poison|(?:.*(?:,| and) )?spells)$/;

/**
 * Boots of Blinding Speed: what cancels the blindness (advantage on saves against spells, or
 * any resistance to magic), or null.
 */
export function blindnessCancelledBy(
  applied: readonly AppliedModifier[],
  defenses: readonly { defense: string; to: string; source: string }[],
): string | null {
  const save = applied.find(
    ({ modifier: m }) =>
      m.type === 'rollMode' &&
      m.on === 'save' &&
      m.mode === 'advantage' &&
      !m.attribute &&
      AGAINST_SPELLS.test(m.situation ?? ''),
  );
  if (save) return save.feature.name;
  return defenses.find((d) => d.to === 'magic' && d.defense !== 'weakness')?.source ?? null;
}

// ---------------------------------------------------------------- homemade items

const HEALTH = ['vitality', 'blood-gift', 'daedric-health'];
const FATIGUE = ['enrichment', 'vigor', 'daedric-fatigue'];
const WATER = 'You can breathe under water.';
const SANCTUARY = 'Physical attacks against you have disadvantage.';
/** Resist blight diseases: advantage on the saves, as the Armory's Resist potions. */
const BLIGHT_RESIST = ['shield-of-armiger', 'seryns-blessing'];
/** Constant spells whose effect is for the table. */
const SPELL_TEXT: Readonly<Record<string, string>> = {
  levitate: 'You can float in any direction; your movement is halved while you do.',
  slowfall: 'You fall slowly: no fall damage and no saves for falling.',
  'swift-swim': 'Your movement is doubled in deep water.',
  'water-breathing': WATER,
  'vivecs-kiss': WATER,
  'water-walking': 'You can walk on water or any liquid.',
  'night-eye': 'Night vision, 60 ft around you.',
  sanctuary: SANCTUARY,
  'sothas-grace': SANCTUARY,
  'fathers-hand': SANCTUARY,
};

/** Dice in a Constant effect count as their average, rounded down (decided), at least 1. */
export function constantAmount(magnitude: Spell['magnitude']): number {
  if (!magnitude) return 0;
  if ('amount' in magnitude) return magnitude.amount;
  const { count, sides, modifier } = parseDice(magnitude.dice);
  return Math.max(1, Math.floor((count * (sides + 1)) / 2 + modifier));
}

/** What a spell bound as a Constant enchantment does, at the strength it was bound with. */
export function constantSpellEffects(spell: Spell): ItemEffect[] {
  const amount = constantAmount(spell.magnitude);
  if (spell.group === 'Feather') return [{ type: 'capacity', amount }];
  if (spell.group === 'Shield') return [{ type: 'ac', amount }];
  if (HEALTH.includes(spell.id)) return [{ type: 'pool', pool: 'health', amount }];
  if (FATIGUE.includes(spell.id)) return [{ type: 'pool', pool: 'fatigue', amount }];
  if (spell.group === 'Elemental Shield' && spell.magnitude && 'dice' in spell.magnitude) {
    const type = SPELL_DEFENSES[spell.id]?.to ?? '';
    return [
      {
        type: 'text',
        text: `Enemies that end their turn within 5 ft of you take ${spell.magnitude.dice} ${type} damage.`,
      },
    ];
  }
  if (BLIGHT_RESIST.includes(spell.id)) {
    return [{ type: 'saveAdvantage', against: 'blight diseases' }];
  }
  if (SPELL_DEFENSES[spell.id]) return [];
  return [{ type: 'text', text: SPELL_TEXT[spell.id] ?? `${spell.name}: ${spell.description}` }];
}

// ---------------------------------------------------------------- the list on the sheet

/** One item in "Worn enchantments": what the sheet applies, and what the player does. */
export interface WornEnchantment {
  itemId: string;
  name: string;
  applied: string[];
  byHand: string[];
}

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

export function wornEnchantments(
  worn: readonly WornItem[],
  names: { attribute: (id: AttributeId) => string; skill: (id: string) => string },
  blindCancelledBy: string | null,
): WornEnchantment[] {
  return worn.map((item) => {
    const applied: string[] = item.enchantment.defenses.map((d) => `${d.defense} to ${d.to}`);
    const byHand: string[] = [];
    for (const e of item.enchantment.effects) {
      switch (e.type) {
        case 'attribute':
          applied.push(`${signed(e.amount)} ${names.attribute(e.attribute)}`);
          break;
        case 'setAttribute':
          applied.push(`${names.attribute(e.attribute)} becomes ${e.value}`);
          break;
        case 'pool':
          applied.push(`${signed(e.amount)} maximum ${e.pool === 'health' ? 'Health' : e.pool}`);
          break;
        case 'capacity':
          applied.push(`${signed(e.amount)} lb carrying capacity`);
          break;
        case 'fatigueRegen':
          applied.push(`regain ${e.amount} more fatigue each turn (Regain, by Fatigue)`);
          break;
        case 'ac':
          applied.push(`${signed(e.amount)} AC`);
          break;
        case 'hit':
          applied.push(
            `${signed(e.amount)} to hit ${
              e.with === 'this'
                ? 'with it'
                : e.with === 'all'
                  ? 'on all attack rolls'
                  : `with ${e.with.toLowerCase()} weapons`
            }`,
          );
          break;
        case 'skill':
          applied.push(`${signed(e.amount)} to ${names.skill(e.skill)} checks`);
          break;
        case 'saveAdvantage':
          applied.push(`advantage on saves against ${e.against} (one click when you roll)`);
          break;
        case 'blinded':
          applied.push(
            blindCancelledBy ? `blindness cancelled by ${blindCancelledBy}` : 'you are Blinded',
          );
          break;
        case 'oneHanded':
          (item.oneHanded ? applied : byHand).push('one-handed');
          break;
        case 'text':
          byHand.push(e.text);
      }
    }
    return { itemId: item.itemId, name: item.name, applied, byHand };
  });
}
