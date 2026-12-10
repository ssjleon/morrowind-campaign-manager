/**
 * How strong a spell an item can hold (Armory, Enchanting, step 2), as the highest spell
 * level rank: 1 Novice ... 5 Master. Pure.
 *
 * - Clothing and jewelry by quality: Common Novice ... Exquisite Expert.
 * - Weapons and ammunition by material, following the material's damage bonus in
 *   weapons.json: +0 Novice, +1 Apprentice, +2 Journeyman, +3 Expert, +4 Master (the book's
 *   table follows this rule; materials it doesn't list use it too).
 * - Armor and shields by material rating R: 1-2 Novice, 3 Apprentice, 4 Journeyman,
 *   5-7 Expert, 8 Master.
 * - Blank parchment holds a spell of any level.
 */
import { WeaponMaterial } from '../models';

export const MASTER_RANK = 5;
export const PARCHMENT_CAPACITY = MASTER_RANK;

const clampRank = (rank: number) => Math.min(MASTER_RANK, Math.max(1, rank));

/** By a weapon material's damage bonus: +0 Novice ... +4 Master. */
export function capacityFromMaterialBonus(damageBonus: number): number {
  return clampRank(damageBonus + 1);
}

/** By material name (weapons.json materials); unknown materials hold Novice spells. */
export function capacityFromMaterial(
  material: string | null,
  materials: readonly WeaponMaterial[],
): number {
  const found = materials.find((m) => m.name.toLowerCase() === material?.toLowerCase());
  return capacityFromMaterialBonus(found?.damageBonus ?? 0);
}

/** By armor or shield rating R. */
export function capacityFromRating(rating: number): number {
  if (rating <= 2) return 1;
  if (rating === 3) return 2;
  if (rating === 4) return 3;
  if (rating <= 7) return 4;
  return 5;
}

const QUALITY_RANK: Record<string, number> = {
  Common: 1,
  Expensive: 2,
  Extravagant: 3,
  Exquisite: 4,
};

/** By clothing quality; null for clothing without one. */
export function capacityFromQuality(quality: string | null | undefined): number | null {
  return quality ? (QUALITY_RANK[quality] ?? null) : null;
}
