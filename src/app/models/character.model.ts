/**
 * A player character as saved in Firestore (characters/{characterId}).
 *
 * Only the player's choices and current resources are saved. Everything that can be
 * worked out from them (final attribute scores, max health, max magicka, AC,
 * fatigue band...) is computed by the rules engine in src/app/rules/ and never stored.
 * IDs refer to entries in the rules data in public/data/.
 *
 * One document goes through these states, told apart by `status`:
 * - 'draft' (CharacterDraft): being created; choices may still be missing.
 * - 'active' (Character): finished at level 1 and played from then on.
 * - 'deleting' (DeletingCharacter): an active character being deleted. Its log entries
 *   (append-only otherwise) may be deleted only in this state, so the app marks the
 *   character first, then deletes the inventory, the log and the document.
 *
 * The inventory and the solo journal are not in this document: they are the
 * subcollections characters/{characterId}/inventory (inventory.model.ts) and
 * characters/{characterId}/log (log.model.ts).
 */
import { PotionEffect } from './potion.model';
import { AttributeId } from './common';
import { Sex } from './races.model';
import { ConditionId } from './rules.model';
import { AttributeDiceSet, AttributeRoll, Roll } from './roll.model';

export type CharacterStatus = 'draft' | 'active' | 'deleting';

/** The steps of character creation, in order. */
export const CREATION_STEPS = [
  'race',
  'class',
  'birthsign',
  'attributes',
  'skills',
  'spells',
  'review',
] as const;
export type CreationStep = (typeof CREATION_STEPS)[number];

/** An Attribute Score Improvement as picked: +2 to one attribute, or +1 to two different. */
export type AsiChoice =
  | { kind: 'single'; attribute: AttributeId }
  | { kind: 'pair'; attributes: [AttributeId, AttributeId] };

/** An attribute score improvement with the level it was taken at (4, 8, 12, 16 or 20). */
export type AttributeScoreImprovement = AsiChoice & { level: number };

/**
 * What the player picked at one level from 2 up (Character.levelHistory). Every key is
 * always present (Firestore has no undefined): null / {} when the level asks for nothing.
 */
export interface LevelEntry {
  /** The hit die for this level, the die value only; the rules add the Endurance mod. */
  health: Roll;
  /** Levels 4, 8, 12, 16 and 20. */
  asi: AsiChoice | null;
  /** Level 3, every class but the Bard. */
  subclassId: string | null;
  /** Bard, levels 3, 6, 9, 11, 14, 17 and 19: the tale's name. */
  tale: string | null;
  /** Feature choices (FeatureChoice.id in classes.json) -> the picked ids. */
  choices: Record<string, string[]>;
}

/** Level history keys: "2" ... "20". */
export type LevelKey = `${number}`;

/** Current (not maximum) resources: these change during play and must be saved. */
export interface CurrentResources {
  health: number;
  magicka: number;
  fatigue: number;
  /** Hit dice spent on short rests since the last long rest. */
  hitDiceSpent: number;
}

/**
 * A spell the character knows: 'starting' (free at creation), 'bought' on the Spellbook
 * page (with the gold paid), or 'added' there for free (a gift, a quest, a scroll learned).
 */
export interface KnownSpell {
  spellId: string;
  source: 'starting' | 'bought' | 'added';
  /** Only for bought spells. Left out (not undefined) otherwise: Firestore has no undefined. */
  pricePaid?: number;
}

/**
 * What a Fortify effect raises: a resource pool's maximum, an attribute, or AC (e.g. the
 * Breton's Dragonskin, +4 AC).
 */
export type FortifyTarget = 'health' | 'magicka' | 'fatigue' | 'armorClass' | AttributeId;

/**
 * A temporary Fortify effect the player added (a potion, a power, a spell). It stays until
 * the player removes it.
 */
export interface FortifyEffect {
  /** Unique within the character, made by the app. */
  id: string;
  /** e.g. "Adrenaline Rush" or "Fortify Strength potion". */
  source: string;
  target: FortifyTarget;
  /** A whole number above 0. */
  amount: number;
}

export type CarryKind = 'feather' | 'burden';

/**
 * Feather (carry more) or Burden (the load counts as heavier), rules/carry.ts. Added by a
 * spell, a potion or an item, or by the player; it stays until the player removes it.
 */
export interface CarryEffect {
  id: string;
  source: string;
  target: 'carry';
  kind: CarryKind;
  /** Pounds, a whole number above 0. */
  amount: number;
  /** e.g. "10 rounds". Never counted. */
  duration: string | null;
  /** What added it by itself (it decides what stacks); left out when typed by hand. */
  origin?: 'cast' | 'potion';
}

/**
 * Fatigue regained at the end of each turn on top of the character's own (Merisan Helm, Potion
 * of Heroism), rules/fatigue.ts. Added by using the item; it stays until the player removes it.
 */
export interface RegenEffect {
  id: string;
  source: string;
  target: 'fatigueRegen';
  amount: number;
  /** e.g. "3 rounds". Never counted. */
  duration: string | null;
}

/** A Versatile weapon held in two hands (rules/two-hands.ts): the player's choice, off without it. */
export interface TwoHandsEffect {
  id: string;
  /** The weapon's name. */
  source: string;
  target: 'twoHands';
  /** The inventory document, or a bound weapon's own id ("bound:longsword:..."). */
  itemId: string;
}

/** The 8 bound spells ("bound-<id>"), and the single pieces some helms summon. */
export type BoundId =
  | 'armor'
  | 'shield'
  | 'battle-axe'
  | 'dagger'
  | 'longbow'
  | 'longsword'
  | 'mace'
  | 'spear'
  | 'cuirass'
  | 'gauntlets'
  | 'boots'
  | 'helm';

/**
 * An active bound weapon, armor or shield (rules/bound.ts). It is only this effect, never an
 * inventory document; it stays until the player ends the spell or takes a long rest.
 */
export interface BoundEffect {
  id: string;
  source: string;
  target: 'bound';
  bound: BoundId;
  /** e.g. "4 rounds". Never counted. */
  duration: string | null;
}

/** Everything in the character's `effects` list, told apart by `target`. */
export type DiseaseKind = 'common' | 'blight' | 'corprus' | 'lycanthropy';
export type DiseaseId =
  | 'witbane'
  | 'rotbone'
  | 'brown-rot'
  | 'other-common'
  | 'ash-woe'
  | 'black-heart'
  | 'ash-chancre'
  | 'chantrax'
  | 'other-blight'
  | 'corprus'
  | 'sanies-lupinus';

/**
 * A disease the character has caught (rules/diseases.ts). It stays until it is cured. The
 * drained points are saved because they are rolled.
 */
export interface DiseaseEffect {
  id: string;
  /** Its name: "Witbane", or what the player called another disease. */
  source: string;
  target: 'disease';
  disease: DiseaseId;
  kind: DiseaseKind;
  /** The attributes it drains: one (common), two (blight), none otherwise. */
  attributes: AttributeId[];
  /** False until the first long rest after catching it. */
  symptoms: boolean;
  /** Points drained and not restored yet. */
  drain: Partial<Record<AttributeId, number>>;
}

export type CreatureKind = 'summon' | 'companion' | 'controlled';

/** How a controlled creature was taken over: 'command' is the two spells and the two items. */
export type ControlBy = 'beast-tongue' | 'command' | 'command-the-dead';

/** The ways to take over a creature (rules/controlled.ts); 'command-any' is the two items. */
export type ControlId =
  'beast-tongue' | 'command-creature' | 'command-humanoid' | 'command-any' | 'command-the-dead';

/**
 * An active summon, tamed companion or creature taken over (rules/creatures.ts, rules/controlled.ts). Its numbers come from the Bestiary and
 * the character's features; only what can't be worked out is saved. No Firestore rule of its own:
 * it goes in the same write as the magicka or charge that brought it.
 */
export interface CreatureEffect {
  id: string;
  target: 'creature';
  kind: CreatureKind;
  /** Bestiary key: "creature:scamp". */
  sourceKey: string;
  /** Its Bestiary name and colour key, so it shows before creatures.json is loaded. */
  name: string;
  color: string | null;
  /** What brought it: a spell, an item, "Green Pact Taming". */
  source: string;
  /** Health lost, so the maximum follows the character's level. */
  lost: number;
  /** Temporary Health left (Empowered Summons). */
  temp: number;
  /** e.g. "6 rounds". Never counted. */
  duration: string | null;
  /** Controlled only: how it was taken over. */
  by?: ControlBy;
  /**
   * Controlled only: its Bestiary Health when it was taken over (like an enemy's `maxHealth`), so
   * "23 / 40" can be logged when it ends without creatures.json.
   */
  max?: number;
  /** Controlled only, for the same line: its maximums when taken over (missing on older ones). */
  maxMagicka?: number;
  maxFatigue?: number;
  /** Magicka and fatigue spent, like `lost` (missing = full; rules/creature-pools.ts). */
  magickaSpent?: number;
  fatigueSpent?: number;
}

export type PlayEffect =
  | FortifyEffect
  | CarryEffect
  | BoundEffect
  | DiseaseEffect
  | RegenEffect
  | TwoHandsEffect
  | CreatureEffect;

/**
 * A condition the player has added, with where it comes from and how long it lasts. Both are
 * labels only: the player removes it when it is over.
 */
export interface AddedCondition {
  id: ConditionId;
  /** e.g. "Paralyze poison". */
  source: string | null;
  /** e.g. "10 rounds". Never counted. */
  duration: string | null;
}

/** A weakness, resistance or immunity the player has added (a spell, a potion, a curse). */
export interface AddedDefense {
  /** Unique within the character, made by the app. */
  id: string;
  defense: 'weakness' | 'resistance' | 'immunity';
  /** A damage type (rules/defenses.ts DAMAGE_TYPES). */
  type: string;
  source: string | null;
  duration: string | null;
  /** A resistance from a Resist X spell or potion: immunity when already resistant. */
  resistEffect: boolean;
}

/**
 * The play state saved on the character (besides `resources` and `gold`). Older documents
 * may lack it; normalizeCharacter() fills in the defaults.
 */
export interface PlayState {
  /** Points of each attribute lost to Damage effects; restored by the player. */
  attributeDamage: Partial<Record<AttributeId, number>>;
  effects: PlayEffect[];
  /** Conditions the player has added (Basic Rules, Conditions); the automatic ones aren't saved. */
  conditions: AddedCondition[];
  /** Weaknesses, resistances and immunities the player has added. */
  addedDefenses: AddedDefense[];
  /**
   * Uses spent of limited powers and features, by key: "feature:<feature id>" (class,
   * specialty, tale), "race:<trait name>", "birthsign:<feature name>" (rules/features.ts).
   */
  powerUses: Record<string, number>;
  /**
   * Feature toggles that are on (Battle Fury, Adrenaline Rush...), by the same keys: the
   * option picked when turning it on (Seven Graces: an attribute id), or ''.
   */
  activeFeatures: Record<string, string>;
  /** Temporary Health (Rallying Banner, The Lord): lost first, cleared by a long rest. */
  tempHealth: number;
  /** Death saves at 0 Health (rules/death-saves.ts); healing above 0 clears them. */
  deathSaves: DeathSaves;
  notes: string;
  /**
   * Ingredient effects learned by eating or brewing (Armory, "Knowing an ingredient"):
   * ingredient id -> indices (0-3) into its effects list. The effects known by training
   * are worked out from the Alchemy proficiency and level (rules/alchemy.ts), not saved.
   */
  learnedIngredientEffects: Record<string, number[]>;
  /** Poisons on weapons (Armory, "Poisons"): weapon inventory document id -> the coating. */
  weaponPoisons: Record<string, WeaponPoison>;
}

/** Death saving throws so far (Basic Rules, "Dropping to 0 Health"). */
export interface DeathSaves {
  /** 0-3. */
  successes: number;
  /** 0-3. */
  failures: number;
  /** The hit that dropped the character was massive damage: the sheet warns, the DM decides. */
  massive: boolean;
}

/** A poison coating a melee weapon until it hits, is wiped or the weapon is sheathed. */
export interface WeaponPoison {
  /** The poison's name: "Standard Paralyze", or a brewed poison's custom name. */
  name: string;
  effects: PotionEffect[];
  /** The Endurance save DC, Poisoner's bonus included, fixed when it was applied. */
  dc: number;
}

/**
 * An attribute score during creation. A score from the in-app roll remembers which set
 * of the pool it came from (`poolIndex`), so each rolled score is used only once.
 */
export type DraftAttribute =
  { method: 'rolled'; value: number; poolIndex: number } | { method: 'manual'; value: number };

/**
 * The Warwyrd during creation. Besides a finished Roll, the player may have picked
 * "Enter my own roll" and typed nothing yet (null) or a number that isn't 1-4: that is
 * saved too, so the option and the typed number survive a reload. Only a valid Roll can
 * finish creation.
 */
export type DraftRoll = Roll | { method: 'manual'; value: number | null };

/** The choices made in the creation wizard. Everything may still be missing. */
export interface CreationChoices {
  name: string;
  raceId: string | null;
  sex: Sex | null;
  classId: string | null;
  /** Warrior and Archer: the Fighting Style's name. */
  fightingStyle: string | null;
  birthsignId: string | null;
  /** The Warrior's Warwyrd; null for other birthsigns. */
  birthsignRoll: DraftRoll | null;
  /** The three d4 the app rolled for the Warwyrd, shown again when the draft is reopened. */
  warwyrdDice: number[] | null;
  /** The eight sets rolled in the app, assigned or not. null until the player rolls. */
  attributePool: AttributeDiceSet[] | null;
  baseAttributes: Partial<Record<AttributeId, DraftAttribute>>;
  /** Skill ids picked from the class's options. */
  chosenSkillProficiencies: string[];
  /** Thief: skill ids with expertise (from the proficient skills). */
  expertiseSkillIds: string[];
  /** The step the player is on, and the furthest step they have reached. */
  currentStep: CreationStep;
  furthestStep: CreationStep;
}

export interface CharacterDraft extends CreationChoices {
  status: 'draft';
  ownerId: string;
  campaignId: null;
  /** Set by the server on every save; null until the first save is confirmed. */
  updatedAt: Date | null;
}

export interface Character extends PlayState {
  status: 'active';
  /** Firebase Auth uid of the player who owns the character. */
  ownerId: string;
  /** The campaign the character plays in, if any. */
  campaignId: string | null;
  name: string;

  sex: Sex;
  raceId: string;
  birthsignId: string;
  /** The Warrior's Warwyrd (3d4 keep highest), set once at creation; null for other birthsigns. */
  birthsignRoll: Roll | null;
  classId: string;
  /** Warrior and Archer: the Fighting Style's name, picked at level 1; otherwise null. */
  fightingStyle: string | null;

  /** 1-20. The DM decides when it changes (milestones); the player sets it on the sheet. */
  level: number;
  /**
   * What was picked at each level from 2 to `level` (keys "2" ... "<level>", exactly). The
   * subclass, tales, ASIs, health rolls and feature choices all come from here
   * (rules/levels.ts), so levelling down removes them. Level 1 health is not rolled (hit die
   * maximum + Endurance mod + Strength mod), so level 1 has no entry.
   */
  levelHistory: Record<string, LevelEntry>;
  /**
   * Entries of levels removed by levelling down (keys always above `level`), offered again
   * when the character levels up through those levels.
   */
  rememberedLevels: Record<string, LevelEntry>;
  /** Scores as rolled (4d6 drop lowest), before race, birthsign, class and ASI bonuses. */
  baseAttributes: Record<AttributeId, AttributeRoll>;
  /** Skill ids picked from the class's "plus N of" list. */
  chosenSkillProficiencies: string[];
  /** Skill ids with expertise (Thief at level 1; later expertise is in levelHistory). */
  expertiseSkillIds: string[];

  knownSpells: KnownSpell[];
  /** Shouts learned outside levelling (a word wall, a master); level picks are in levelHistory. */
  knownShoutIds: string[];

  gold: number;
  /** null means "full": a new character starts with every resource at its maximum. */
  resources: CurrentResources | null;

  /** When creation was finished. */
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** A draft as the app writes it; the server sets updatedAt. */
export type DraftToSave = Omit<CharacterDraft, 'updatedAt'>;

/** A finished character as written at the end of creation; the server sets the timestamps. */
export type NewCharacter = Omit<Character, 'createdAt' | 'updatedAt'>;

/** An active character being deleted (see the header). */
export type DeletingCharacter = Omit<Character, 'status'> & { status: 'deleting' };

/** Any character document. Check `status` to tell a draft from a finished character. */
export type CharacterDoc = CharacterDraft | Character | DeletingCharacter;

/** A Firestore document together with its document id. */
export type WithId<T> = T & { id: string };
