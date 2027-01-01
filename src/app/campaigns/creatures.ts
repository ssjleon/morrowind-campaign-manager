/**
 * A character's summons, companions and controlled creatures as stat blocks, pure: the Bestiary's block with the numbers
 * the owner's features change (rules/creatures.ts). Everything is changed in the block itself,
 * its texts too, so what is shown and what is rolled always agree. The player's sheet and the
 * DM screen both use it.
 */
import { AttributeId, CreatureEffect, NamedText, PlayEffect } from '../models';
import {
  bonusesFor,
  creatureBar,
  creatureEffects,
  creatureHealth,
  creatureMaxHealth,
  creatureName,
  CreatureOwner,
} from '../rules/creatures';
import { CreaturePools, poolsOf } from '../rules/creature-pools';
import { formatBonus } from '../rules/roll-parts';
import { listedSaves } from '../rules/stat-block-rolls';
import { addDamage, changeHit, isAttackText } from '../rules/stat-block-text';
import { BestiaryEntry } from './bestiary';
import type { EnemyBlock } from './stat-block';

/** Green Pact Taming: "its attack bonus is your proficiency bonus + 3". */
const COMPANION_HIT = 3;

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
  creature: Pick<CreatureEffect, 'kind' | 'color' | 'name' | 'max'>,
  owner: CreatureOwner,
): EnemyBlock {
  const companion = creature.kind === 'companion';
  const prof = owner.proficiencyBonus;
  const bonuses = bonusesFor(owner, creature);
  const sum = (of: 'hit' | 'damage' | 'saves') => bonuses.reduce((n, b) => n + b[of], 0);
  const damage = sum('damage');
  const apex = bonuses.some((b) => b.apex);

  const changed = (items: readonly NamedText[]): NamedText[] =>
    items.map((i) => ({
      ...i,
      text:
        addDamage(
          changeHit(i.text, (hit) => (companion ? prof + COMPANION_HIT : hit) + sum('hit')),
          damage,
        ) + (apex && isAttackText(i.text) ? ' Counts as Silver-grade.' : ''),
    }));

  const listed = listedSaves(block.saves);
  const saves = sum('saves')
    ? block.attributes
        .map(
          (a) => `${ATTRIBUTE_NAMES[a.id]} ${formatBonus((listed[a.id] ?? a.mod) + sum('saves'))}`,
        )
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
    loot: creature.kind === 'summon' ? [] : block.loot,
  };
}

/** A creature as the sheet and the DM screen show it. */
export interface CreatureView {
  effect: CreatureEffect;
  /** "Scamp (Manami)". */
  name: string;
  /** Null until the Bestiary is loaded (or its entry is gone). */
  stats: {
    block: EnemyBlock;
    health: number;
    max: number;
    bar: number;
    pools: CreaturePools;
  } | null;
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
        pools: poolsOf(block, effect),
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
