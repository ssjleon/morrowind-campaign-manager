/**
 * A character's summons and companions as stat blocks, pure: the Bestiary's block with the numbers
 * the owner's features change (rules/creatures.ts). Everything is changed in the block itself,
 * its texts too, so what is shown and what is rolled always agree. The player's sheet and the
 * DM screen both use it.
 */
import { AttributeId, CreatureEffect, NamedText, PlayEffect } from '../models';
import { parseDice } from '../rules/dice-expression';
import {
  bonusesFor,
  creatureBar,
  creatureEffects,
  creatureHealth,
  creatureMaxHealth,
  creatureName,
  CreatureOwner,
} from '../rules/creatures';
import { formatBonus } from '../rules/roll-parts';
import { listedSaves } from '../rules/stat-block-rolls';
import { BestiaryEntry } from './bestiary';
import type { EnemyBlock } from './stat-block';

/** Green Pact Taming: "its attack bonus is your proficiency bonus + 3". */
const COMPANION_HIT = 3;

const DICE = String.raw`\d+d\d+(?:\s*[+\-\u2212]\s*\d+)?`;
const ATTACK = /\b((?:(?:melee|ranged)(?: or ranged)? )?(?:spell |weapon )?attack:? )([+\-\u2212]\d+)/gi;
/** "6 (1d8 + 2) physical damage", or the two-handed "9 (1d10 + 4) with two hands". */
const FIRST_DAMAGE = new RegExp(String.raw`(?:(\d+) \()?(${DICE})(\))?(?= (?:\w+ )?damage)`, 'i');
const TWO_HANDS = new RegExp(String.raw`(\d+) \((${DICE})\)(?= with two hands)`, 'i');

const number = (text: string) => Number(text.replace('\u2212', '-'));

/** "1d8 + 2" and 3 -> "1d8 + 5". */
function addToDice(dice: string, bonus: number): string {
  const d = parseDice(dice.replace('\u2212', '-').replace(/\s+/g, ''));
  const modifier = d.modifier + bonus;
  const tail = modifier ? ` ${modifier < 0 ? '-' : '+'} ${Math.abs(modifier)}` : '';
  return `${d.count}d${d.sides}${tail}`;
}

/** The first damage roll of an attack or ability with the bonus added, its average too. */
function addDamage(text: string, bonus: number): string {
  if (!bonus) return text;
  return text
    .replace(FIRST_DAMAGE, (_m, average: string | undefined, dice: string, close = '') =>
      average === undefined
        ? addToDice(dice, bonus) + close
        : `${Number(average) + bonus} (${addToDice(dice, bonus)}${close}`,
    )
    .replace(
      TWO_HANDS,
      (_m, average: string, dice: string) =>
        `${Number(average) + bonus} (${addToDice(dice, bonus)})`,
    );
}

const ATTRIBUTE_NAMES: Record<AttributeId, string> = {
  strength: 'Strength',
  intelligence: 'Intelligence',
  willpower: 'Willpower',
  agility: 'Agility',
  speed: 'Speed',
  endurance: 'Endurance',
  personality: 'Personality',
  luck: 'Luck',
};

/** The Bestiary block with the owner's name and numbers. */
export function creatureBlock(
  block: EnemyBlock,
  creature: Pick<CreatureEffect, 'kind' | 'color' | 'name'>,
  owner: CreatureOwner,
): EnemyBlock {
  const companion = creature.kind === 'companion';
  const prof = owner.proficiencyBonus;
  const bonuses = bonusesFor(owner, creature);
  const sum = (of: 'hit' | 'damage' | 'saves') => bonuses.reduce((n, b) => n + b[of], 0);
  const damage = sum('damage');
  const apex = bonuses.some((b) => b.apex);
  const isAttack = (text: string) => new RegExp(ATTACK.source, 'i').test(text);

  const changed = (items: readonly NamedText[]): NamedText[] =>
    items.map((i) => ({
      ...i,
      text:
        addDamage(
          i.text.replace(
            ATTACK,
            (_m, label: string, bonus: string) =>
              label + formatBonus((companion ? prof + COMPANION_HIT : number(bonus)) + sum('hit')),
          ),
          damage,
        ) + (apex && isAttack(i.text) ? ' Counts as Silver-grade.' : ''),
    }));

  const listed = listedSaves(block.saves);
  const saves = sum('saves')
    ? block.attributes
        .map((a) => `${ATTRIBUTE_NAMES[a.id]} ${formatBonus((listed[a.id] ?? a.mod) + sum('saves'))}`)
        .join(', ')
    : block.saves;

  const health = creatureMaxHealth(creature, block, owner);
  const ac = block.ac + (companion ? prof : 0);
  const changes = [
    ...(companion
      ? [
          `Green Pact Taming: AC ${block.ac} + your proficiency bonus ${prof}; Health (level ${block.level} + your level ${owner.level}) × 5, or its own ${block.health} if higher; attack bonus your proficiency bonus + ${COMPANION_HIT}.`,
        ]
      : []),
    ...bonuses.map((b) => {
      const parts = [
        b.hit ? `${formatBonus(b.hit)} to hit` : '',
        b.damage ? `${formatBonus(b.damage)} damage` : '',
        b.saves ? `${formatBonus(b.saves)} to saving throws` : '',
        b.health ? `${formatBonus(b.health)} Health` : '',
        b.apex ? 'commanded to attack, it attacks twice; its attacks count as Silver-grade' : '',
      ].filter(Boolean);
      return `${b.source}: ${parts.join(', ')}.`;
    }),
  ];

  return {
    ...block,
    name: creatureName(creature.name, owner.name),
    ac,
    acText: companion ? `${ac}${block.acText.replace(/^\d+/, '')}` : block.acText,
    health,
    healthText: health === block.health ? block.healthText : String(health),
    saves,
    lines:
      saves === block.saves
        ? block.lines
        : [
            { label: 'Saving Throws', text: saves! },
            ...block.lines.filter((l) => l.label !== 'Saving Throws'),
          ],
    actions: changed(block.actions),
    reactions: changed(block.reactions),
    traits: changes.length
      ? [{ name: 'Your features', text: changes.join(' ') }, ...block.traits]
      : block.traits,
    // "Summoned creatures drop no loot and have no soul to trap." (Bestiary, p. 6)
    loot: companion ? block.loot : [],
  };
}

/** A creature as the sheet and the DM screen show it. */
export interface CreatureView {
  effect: CreatureEffect;
  /** "Scamp (Manami)". */
  name: string;
  /** Null until the Bestiary is loaded (or its entry is gone). */
  stats: { block: EnemyBlock; health: number; max: number; bar: number } | null;
}

export function creatureViews(
  effects: readonly PlayEffect[],
  owner: CreatureOwner,
  blockOf: (key: string) => EnemyBlock | null,
): CreatureView[] {
  return creatureEffects(effects).map((effect) => {
    const bestiary = blockOf(effect.sourceKey);
    const block = bestiary && creatureBlock(bestiary, effect, owner);
    return {
      effect,
      name: creatureName(effect.name, owner.name),
      stats: block && {
        block,
        health: creatureHealth(effect, block.health),
        max: block.health,
        bar: creatureBar(effect, block.health),
      },
    };
  });
}

/** The beasts a Beastmaster of this level can tame: the Beasts family, level no higher. */
export function tameable(list: readonly BestiaryEntry[], level: number): BestiaryEntry[] {
  return list
    .filter((e) => e.kind === 'creature' && e.group === 'beasts' && e.level <= level)
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}
