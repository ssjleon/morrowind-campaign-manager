/**
 * Poisons on melee weapons (Armory, "Poisons"): which potions can coat a blade, which
 * weapons take one, the save DC, and the coatings kept in the play state (weapon inventory
 * id -> WeaponPoison). Pure.
 */
import { PotionEffect, PotionQuality, Weapon, WeaponPoison } from '../models';
import { potionEffectsText } from './alchemy';
import { DamageFormula, formatDice, parseDice } from './dice-expression';

/** Poison DC by quality: Bargain 10 ... Exclusive 14. */
export const POISON_DC: Record<PotionQuality, number> = {
  Bargain: 10,
  Cheap: 11,
  Standard: 12,
  Quality: 13,
  Exclusive: 14,
};

/**
 * A coating lasts until a hit, a wipe, sheathing, or 10 rounds. The rounds are only shown as
 * text: the players count them and press Wipe.
 */
export const POISON_ROUNDS = 10;

/** Where a poison's DC comes from, for its explanation on the sheet. */
export const POISON_DC_TEXT =
  "Endurance save. The poison's quality sets it (10 Bargain to 14 Exclusive), plus your proficiency bonus with Poisoner when it was applied.";

/** The Assassin feature (level 1): coating is a bonus action and the DC goes up by Prof. */
export const POISONER = 'Poisoner';

/** What a potion is, for coating: its effects, quality and whether it is a poison. */
export interface PotionInfo {
  name: string;
  quality: PotionQuality | null;
  poison: boolean;
  effects: PotionEffect[];
}

/** Why this potion can't coat a blade, or null when it can (all its effects harmful). */
export function coatProblem(potion: PotionInfo): string | null {
  if (potion.poison && potion.quality) return null;
  if (potion.effects.some((e) => e.harmful) && potion.effects.some((e) => !e.harmful)) {
    return "A potion with helpful effects can be drunk, but it can't coat a blade";
  }
  return 'Only a poison (every effect harmful) can coat a weapon';
}

/** Melee weapons only: not ranged or thrown weapons (Marksman), not ammunition. */
export function canBeCoated(weapon: Weapon | null, category: string): boolean {
  return !!weapon && category !== 'ammunition' && weapon.skill !== 'Marksman';
}

/** The save DC: by quality, plus the proficiency bonus with Poisoner. */
export function poisonDC(
  quality: PotionQuality,
  poisoner: boolean,
  proficiencyBonus: number,
): number {
  return POISON_DC[quality] + (poisoner ? proficiencyBonus : 0);
}

/** Coating takes an action, a bonus action with Poisoner. */
export function coatAction(poisoner: boolean): string {
  return poisoner ? 'a bonus action' : 'an action';
}

/** The coating made from a potion. */
export function coating(
  potion: PotionInfo,
  poisoner: boolean,
  proficiencyBonus: number,
): WeaponPoison {
  return {
    name: potion.name,
    effects: potion.effects,
    dc: poisonDC(potion.quality!, poisoner, proficiencyBonus),
  };
}

/** The coatings with one weapon coated (replacing what was on it). */
export function coatWeapon(
  poisons: Record<string, WeaponPoison>,
  weaponId: string,
  poison: WeaponPoison,
): Record<string, WeaponPoison> {
  return { ...poisons, [weaponId]: poison };
}

/** The coatings without this weapon's: spent on a hit, wiped, or the weapon sheathed. */
export function withoutPoison(
  poisons: Record<string, WeaponPoison>,
  weaponId: string,
): Record<string, WeaponPoison> {
  if (!(weaponId in poisons)) return poisons;
  const { [weaponId]: _gone, ...rest } = poisons;
  return rest;
}

/**
 * What the target suffers on a hit: "Poison: target makes an Endurance save DC 12; on a
 * failure: Paralyze for 5 rounds". Paralyze adds the repeated save.
 */
export function poisonHitText(poison: WeaponPoison): string {
  const repeat = poison.effects.some((e) => e.effect === 'Paralyze')
    ? '. A paralyzed target repeats the save at the end of each of its turns'
    : '';
  return `Poison (${poison.name}): the target makes an Endurance save DC ${poison.dc}; on a failure: ${potionEffectsText(poison.effects)}${repeat}.`;
}

/** The effects of a poison that deal poison damage (rolled once, on a failed save). */
const DAMAGE_EFFECTS = new Set(['Poison', 'Damage Health', 'Drain Health']);

/** A poison's damage roll: "3d6" for a Standard Poison, "3d6 + 2" for a Calcinator brew. */
export interface PoisonDamage {
  label: string;
  formula: DamageFormula;
}

/**
 * The damage rolls a coating deals when the target fails its Endurance save: each Poison,
 * Damage Health or Drain Health effect whose strength is dice. Never doubled on a critical
 * (it is the poison's damage, not the weapon's dice).
 */
export function poisonDamage(poison: WeaponPoison): PoisonDamage[] {
  return poison.effects.flatMap((e) => {
    if (!DAMAGE_EFFECTS.has(e.effect) || !e.strength) return [];
    try {
      const dice = parseDice(e.strength);
      return [{ label: `${formatDice(dice)} poison`, formula: { dice, parts: [] } }];
    } catch {
      return [];
    }
  });
}
