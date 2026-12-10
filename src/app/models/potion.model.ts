/**
 * Potions brewed by the player and poisons on weapons (Armory, "Alchemy" and "Poisons").
 * A brewed potion's numbers come from a roll and the apparatus owned when it was brewed,
 * so they are saved with it and never change.
 */
import { PotionQuality } from './items.model';

/** One effect of a potion: its strength and duration at its quality. */
export interface PotionEffect {
  /** The effect's name, e.g. "Restore Health", "Drain Strength", "Paralyze". */
  effect: string;
  quality: PotionQuality;
  /** "3d6 + 2", "+2", "adv.", "yes"; null when it has no strength (a cure, Vampirism). */
  strength: string | null;
  /** Rounds (minutes out of combat); null when it works at once (Restore, Cure, Poison). */
  durationRounds: number | null;
  harmful: boolean;
}

/** A potion the player brewed: stored on its inventory document (`brew`). */
export interface BrewedPotion {
  /** The quality the Alchemy check rolled (Alembic may lower single side effects). */
  quality: PotionQuality;
  /** Every effect is harmful: it can coat a melee weapon. */
  poison: boolean;
  effects: PotionEffect[];
}
