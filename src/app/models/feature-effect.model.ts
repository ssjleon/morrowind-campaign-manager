/**
 * What a class feature, Bard tale, racial trait or birthsign feature does on the sheet, in a
 * shape the rules engine reads (rules/features.ts). Every feature in classes.json, races.json
 * and birthsigns.json carries one `effect` next to its rulebook text (generated once from the
 * text and checked by hand); models/feature-effects-data.spec.ts checks that each has the data
 * its kind needs. The sheet automates a feature only when it supports every part of its data
 * (`automated()` in rules/features.ts); the others show as text until their batch is built.
 */
import { ControlId } from './character.model';
import { AttributeId, SpellLevel, SpellSchool } from './common';
import { ConditionId } from './rules.model';
import { WeaponSkill } from './weapons.model';

/**
 * - passive: always on (or while its `when` holds); changes numbers or shows a reminder.
 * - power: used actively, with limited uses and/or a cost.
 * - toggle: switched on (paying its cost / a use) and off; its modifiers apply while on.
 * - reaction: used in response to something (`trigger`); a button, or a follow-up on a roll.
 * - inPlay: decided at the table; stays text (`reason` says why).
 * Modifiers of passives, powers and reactions always apply; a toggle's only while it is on.
 */
export type FeatureKind = 'passive' | 'power' | 'toggle' | 'reaction' | 'inPlay';

/** What resets the uses: 'short' = a short or a long rest; 'long' = a long rest ("per day" too). */
export type FeatureReset = 'short' | 'long';

/**
 * How many uses: a number, the proficiency bonus, an attribute mod (at least `min`), or by
 * class level (`{ "1": 2, "5": 3 }`: 2 from level 1, 3 from level 5).
 */
export type UsesCount =
  number | 'prof' | { attribute: AttributeId; min: number } | { byLevel: Record<string, number> };

export type FeatureAction = 'action' | 'bonus' | 'reaction' | 'free' | 'shortRest';

/** A value or dice that grows with the class level (`{ "1": "1d6", "5": "1d8" }`). */
export type ByLevel<T> = T | { byLevel: Record<string, T> };

/**
 * When a modifier applies. All listed conditions must hold. `toggle:<featureId>` = while that
 * toggle is on.
 */
export type FeatureWhen =
  | 'wearingArmor'
  | 'noArmor'
  | 'heavyArmor'
  | 'noHeavyArmor'
  | 'notHeavyLoad'
  | 'shield'
  | 'dualWielding'
  | 'emptyOffHand'
  | 'bladeDiscipline'
  | 'conscious'
  /** An undead summon is active (Bone Armor). */
  | 'undeadSummon'
  | `toggle:${string}`;

/** Which spells a modifier touches (all given fields must match). */
export interface SpellFilter {
  levels?: SpellLevel[];
  schools?: SpellSchool[];
  ids?: string[];
  groups?: string[];
  /** Only the Wizard's devoted schools. */
  devoted?: true;
  /** Only touch spells (a melee spell attack). */
  touch?: true;
}

/** Which attacks a modifier touches (all given fields must match). */
export interface WeaponFilter {
  skills?: WeaponSkill[];
  melee?: true;
  ranged?: true;
  hands?: 1 | 2;
  /** Weapons that use Strength to hit (Battle Fury). */
  strength?: true;
  /** Unarmed strikes only. */
  unarmed?: true;
  /** Bows and crossbows (not thrown weapons). */
  shoots?: true;
}

/** Where a reminder shows. */
export type NoteTarget =
  'save' | 'check' | 'attack' | 'initiative' | 'spell' | 'ac' | 'damage' | 'item' | 'shout';

/** The exertions of the Basic Rules' fatigue costs. */
export type Exertion = 'powerAttack' | 'dualPowerAttack' | 'block' | 'sprint' | 'leap';

/** A DC shown with a feature: 8 + Prof + an attribute mod (or the weapon's), or a school's DC. */
export interface FeatureDC {
  label: string;
  attribute?: AttributeId | 'weapon';
  school?: SpellSchool;
  /** A save that comes with a hit: the DC also shows on these attacks ({} = all of them). */
  onAttacks?: WeaponFilter;
}

export type FeatureModifier = { when?: FeatureWhen[] } &
  /** Magicka cost: `half` (round up) first, then `times` (round down), then `minus` (min 1); `free` = 0. */
  (
    | {
        type: 'spellCost';
        spells: SpellFilter;
        minus?: number;
        half?: true;
        times?: number;
        free?: true;
      }
    | { type: 'ac'; value: number }
    | { type: 'hit'; value: number; weapons?: WeaponFilter }
    /** Every attack roll, spells and shield bashes too (Fury -2). */
    | { type: 'attackBonus'; value: number }
    /** +value to one skill's checks (Surefeet). */
    | { type: 'skillBonus'; skill: string; value: number }
    | { type: 'damage'; value?: ByLevel<number>; dice?: string; weapons?: WeaponFilter }
    /** Critical range widened by `value` (20 → 19-20) for weapons or spell attacks. */
    | { type: 'critRange'; value: number; weapons?: WeaponFilter; spells?: true }
    /** Critical hits roll one extra weapon damage die. */
    | { type: 'critExtraDie'; weapons?: WeaponFilter }
    /** Damage dice of these weapons that roll `max` or less are rerolled once. */
    | { type: 'rerollLow'; max: number; weapons?: WeaponFilter }
    /** Off-hand attacks add the attribute mod to damage. */
    | { type: 'offHandMod' }
    /** Dual wielding with any one-handed weapons, not only Light ones. */
    | { type: 'dualWieldAny' }
    | { type: 'save'; value: number }
    /** + Prof on saves against this kind of disease (rules/diseases.ts). */
    | { type: 'diseaseSave'; against: 'common' }
    | { type: 'saveDC'; value: number; schools: SpellSchool[] }
    /** Adds an attribute mod to the damage of spells. */
    | { type: 'spellDamage'; attribute: AttributeId; spells: SpellFilter }
    | { type: 'movement'; value: number }
    /** A d20 below `value` counts as `value` on these skill checks ('proficient': any proficient skill). */
    | { type: 'skillFloor'; value: number; skills: string[] | 'proficient' }
    | { type: 'jackOfAllTrades' }
    | { type: 'expertise'; skill: string }
    /** Sets (`value`) or lowers (`minus`, min 1) an exertion's fatigue cost. */
    | { type: 'exertionCost'; exertion: Exertion; value?: number; minus?: number }
    | { type: 'noHeavyArmorFatigue' }
    /** The Block reaction with a one-handed melee weapon, using this attribute (Rogue Parry). */
    | { type: 'blockWithWeapon'; attribute: AttributeId }
    | { type: 'saveProficiency'; attribute: AttributeId }
    /** Damage type multipliers (types: physical, fire, frost, shock, poison, magic, ...). */
    | { type: 'defense'; defense: 'immunity' | 'resistance' | 'weakness'; to: string }
    | { type: 'durationMultiplier'; value: number; spells: SpellFilter }
    /**
     * What a feature gives the character's summons or companions (rules/creatures.ts). `keep`:
     * how many at once (the highest counts); `apex`: attacks twice, Silver-grade.
     */
    | {
        type: 'creature';
        of: 'summon' | 'companion';
        /** Only undead ones. */
        undead?: true;
        keep?: number;
        hit?: number | 'prof';
        damage?: number | 'prof';
        saves?: number | 'prof';
        healthPerLevel?: number;
        /** Temporary Health a new summon starts with, per character level. */
        tempPerLevel?: number;
        apex?: true;
      }
    | { type: 'healingBonus'; attribute: AttributeId; spells: SpellFilter }
    | { type: 'healingMax'; spells: SpellFilter }
    | { type: 'conditionImmune'; conditions: ConditionId[] }
    | { type: 'noCasting' }
    /** Potions you drink restore + Prof (Potent Draughts). */
    | { type: 'potionBonus' }
    /** Like a Fortify effect while it applies (Adrenaline Rush, Berserk). */
    | { type: 'fortify'; target: 'health' | 'fatigue' | AttributeId; amount: number }
    /** +value to checks of an attribute; 'chosen' = the toggle's picked attribute (Seven Graces). */
    | { type: 'checkBonus'; attribute: AttributeId | 'chosen'; value: number }
    | { type: 'attacks'; count: number }
    /**
     * An option in the damage roll of matching attacks (Sneak Attack, Quarry, Stunning Strike).
     * `later`: damage the target takes afterwards (Rending Claws' bleeding), rolled on its own and
     * never part of the hit; "{dice}" in the label stands for its dice after upgrades.
     */
    | {
        type: 'damageOption';
        label: string;
        later?: { dice: string; label: string };
        dice?: ByLevel<string>;
        weapons?: WeaponFilter;
        cost?: FeatureCost;
        dc?: FeatureDC;
        /** The toggle ends when the option is used (Feint). */
        endsToggle?: true;
      }
    /** An unarmed strike option with its own damage (Bite, Claws). */
    | { type: 'unarmedAttack'; label: string; dice: string; attribute: AttributeId }
    /** The unarmed strike damage die (Martial Arts). */
    | { type: 'unarmedDie'; dice: ByLevel<string> }
    | { type: 'dc'; dc: FeatureDC }
    /** A roll button on the active toggle (North Wind's 4d6 each turn). */
    | { type: 'rollButton'; dice: string; label: string }
    | {
        type: 'note';
        on: NoteTarget;
        text: string;
        attribute?: AttributeId;
        spells?: SpellFilter;
        /** Only for shouts of this many words. */
        words?: number;
      }
    /**
     * Advantage or disadvantage on these d20 rolls: pre-selected in the roll's choice, never
     * forced. With a `situation` the sheet can't know ("against spells") it is only a hint;
     * it must read well after "Advantage".
     */
    | {
        type: 'rollMode';
        on: 'save' | 'check' | 'attack' | 'initiative';
        mode: 'advantage' | 'disadvantage';
        attribute?: AttributeId;
        skills?: string[];
        weapons?: WeaponFilter;
        situation?: string;
      }
    /** Wizard Overcharge: a cast option for these spells (half the cost again, round up). */
    | { type: 'overcharge'; spells: SpellFilter }
    /** Sneak Attack: +value damage per die (Writ of Execution). */
    | { type: 'sneakAttackPerDie'; value: number }
    /** Sneak Attack also on touch spells with a hit roll (Nightblade Spell Strike). */
    | { type: 'sneakAttackSpells' }
    /** Rolling Sneak Attack restores magicka = the number of dice (Absorbing Blade). */
    | { type: 'absorbingBlade' }
    /** Rolling initiative with fewer than `below` fatigue regains `amount` (Second Breath). */
    | { type: 'initiativeFatigue'; below: number; amount: number }
    /** Rolling initiative with no uses of `feature` left regains `count` (Living Legend). */
    | { type: 'initiativeRegain'; feature: string; count: number }
    /** Short rest option: extra Health (Song of Rest). */
    | { type: 'songOfRest'; dice: ByLevel<string> }
    /** Armory and Spellbook purchases cost `percent` less, rounded down (Trader's Eye). */
    | { type: 'priceDiscount'; percent: number }
    /** Dragon Aspect: the Voice recovers at the start of each turn, whatever the words. */
    | { type: 'voiceEachTurn' }
    /** Enchanting: full charge = soul × `times` (Deep Charge). */
    | { type: 'enchantCharge'; times: number }
    /** Using a Used or Strikes enchantment can spend one more use to overcharge it. */
    | { type: 'overchargeItem' }
    /** Constant enchantments need a soul of `value` or more (Lesser Bindings). */
    | { type: 'constantSoulMin'; value: number }
    /** Made items use your own Spell Save DC + value and spell attack + value. */
    | { type: 'makerBonus'; value: number }
    /** Recharging enchanted items with magicka: each point restores `perMagicka` charge. */
    | { type: 'rechargeWithMagicka'; perMagicka: number }
    /**
     * Repairing gear: checks never fail (Armor Training), no tool use is spent during a short
     * rest (Armor Training), it takes a bonus action (Stronghold Smith).
     */
    | { type: 'repair'; neverFails?: true; freeOnShortRest?: true; bonusAction?: true }
    /** Armor pieces can't go below this durability (Stronghold Smith, while conscious). */
    | { type: 'armorFloor'; value: number }
    /** Upgrades of another feature of the same character (by feature id). */
    | { type: 'uses'; feature: string; count: UsesCount }
    | { type: 'reset'; feature: string; reset: FeatureReset }
    /**
     * New dice for a feature's damage option (`option`: its index, default 0), or for what it does
     * `later`, which may then stack (`stacks`: Thousand Cuts, three bleeds).
     */
    | { type: 'dice'; feature: string; dice: string; option?: number; stacks?: number }
    /** A new label for a feature's damage option (Soul Grip: Mystic Strike works on 1–5). */
    | { type: 'optionLabel'; feature: string; label: string }
    /** A feature's damage option also does what another feature's does, for free (Clawmaster). */
    | { type: 'optionAlso'; feature: string; also: string }
    /** A feature's duration, as text (Master of the Bottle). */
    | { type: 'duration'; feature: string; duration: string }
    /** A technique with this label gets the new text or cost; an unknown label adds one. */
    | { type: 'technique'; feature: string; label: string; text: string; fatigue?: number }
    /** More damage dice for these shouts (Dragon Aspect). */
    | { type: 'shoutDice'; shouts: string[]; dice: string }
    /** After a melee weapon hit these spells land without a hit roll (Battle Magus). */
    | { type: 'spellAutoHit'; spells: SpellFilter }
    /** A feature's cost, or its damage option's, becomes 0 (`free`) or this fatigue. */
    | { type: 'featureCost'; feature: string; free?: true; fatigue?: number }
    /** The feature may be used in heavy armor (Iron Hide for Battle Fury). */
    | { type: 'allowInHeavyArmor'; feature: string }
  );

export interface FeatureCost {
  fatigue?: number;
  magicka?: number;
}

/** What using a power, reaction or toggle does at once (besides spending uses and costs). */
export type FeatureResult =
  /** Heal: dice + `perLevel` × level + an attribute mod; `full` = to max; excess → temp Health. */
  | {
      type: 'heal';
      dice?: string;
      perLevel?: number;
      attribute?: AttributeId;
      full?: true;
      excessToTemp?: true;
    }
  | {
      type: 'restore';
      pool: 'fatigue' | 'magicka';
      amount?: number;
      perLevel?: number;
      dice?: string;
    }
  /** Loses `amount` of a pool (Berserk's end). */
  | { type: 'spend'; pool: 'fatigue' | 'magicka'; amount: number }
  | { type: 'tempHealth'; perLevel: number }
  /** Health set to `value` (Undying). */
  | { type: 'setHealth'; value: number }
  /** The player types an amount: spent or gained (max: 3 × Prof, or `perLevel` × level). */
  | {
      type: 'amount';
      pool: 'health' | 'fatigue' | 'magicka';
      direction: 'spend' | 'gain';
      max?: 'prof3' | { perLevel: number };
    }
  | { type: 'spendFatigue'; fraction: 'halfCurrentUp' }
  | { type: 'addCondition'; condition: ConditionId }
  | { type: 'removeCondition'; conditions: ConditionId[] }
  /** Ends one disease the player picks, never Corprus (Cleansing Touch). */
  | { type: 'cureDisease' }
  /** A roll shown in the result: dice + attribute mod + perLevel × level. */
  | {
      type: 'roll';
      dice: ByLevel<string>;
      label: string;
      attribute?: AttributeId;
      perLevel?: number;
    }
  /** A damage option offered in the damage roll, spending a use (Charged Steel, Holy Strike). */
  | { type: 'damageOption'; label: string; dice: ByLevel<string>; weapons?: WeaponFilter }
  /** A cast without magicka of a known spell matching the filter. */
  | { type: 'freeCast'; spells: SpellFilter; overcharged?: true }
  /** A spell attack (Star-Curse): the school's hit roll, then dice on a hit. */
  | { type: 'spellAttack'; school: SpellSchool; dice: string; label: string }
  /** Argonian Histskin: spend hit dice, heal their roll. */
  | { type: 'hitDiceHeal' }
  /** Mage Meditation: on a short rest, magicka `perLevel` × level and one item 1 use back. */
  | { type: 'meditation'; perLevel: number }
  | { type: 'halveDamage' }
  /** The hit becomes a critical (Silent Death). */
  | { type: 'critical' }
  /** A follow-up on a roll result: roll the same d20 roll again and use the new one. */
  | { type: 'reroll' }
  /** A follow-up on a roll result: it succeeds instead (only rolls of `attribute`, if given). */
  | { type: 'succeed'; attribute?: AttributeId }
  /** Spends one use of another feature (Cutting Words: a Bardic Tale use). */
  | { type: 'spendUse'; feature: string }
  /** Monk techniques: pick one, pay its fatigue. */
  | { type: 'techniques'; options: { label: string; fatigue: number; text: string }[] }
  /** Escalating save: DC `dc` + `step` per use since the last long rest; success sets Health 1. */
  | { type: 'escalatingSave'; attribute: AttributeId; dc: number; step: number }
  | { type: 'voiceStep' }
  /** One active summon stays for this long (Master Conjurer). */
  | { type: 'longSummon'; duration: string }
  /** Takes over a creature (rules/controlled.ts); a save is asked about when a `dc` is there. */
  | { type: 'control'; control: ControlId; duration: string }
  /** Offered when a companion drops to 0 Health: it has 1 instead (Apex Pack). */
  | { type: 'companionStands' }
  /** Master of the Way: a three-word shout after which the Voice stays ready (picked when shouting). */
  | { type: 'voiceKept' }
  /** Scroll Hoard: a free scroll of a known spell up to `maxLevel`, fading at the long rest. */
  | { type: 'freeScroll'; maxLevel: SpellLevel }
  /** Master Artificer: enchant with an unknown spell up to `maxLevel` from a scroll. */
  | { type: 'bindFromScroll'; maxLevel: SpellLevel }
  | { type: 'dc'; dc: FeatureDC };

export interface FeatureEffect {
  kind: FeatureKind;
  modifiers?: FeatureModifier[];
  uses?: { count: UsesCount; reset: FeatureReset };
  action?: FeatureAction;
  cost?: FeatureCost;
  result?: FeatureResult[];
  /** What a toggle does when it ends (Berserk: −10 fatigue). */
  onEnd?: FeatureResult[];
  /** Usable only while these hold (Relentless Fury: while furious). */
  requires?: FeatureWhen[];
  /** Refused while these hold (Battle Fury in heavy armor, unless Iron Hide). */
  refusedWhen?: FeatureWhen[];
  /** Reactions: what triggers it. */
  trigger?: string;
  /** Reactions offered as a follow-up on these roll results (Indomitable on saves). */
  followUp?: ('attack' | 'save' | 'check')[];
  /** A duration ("1 minute"), shown as text only: the player ends the effect. */
  duration?: string;
  /** Toggles that ask for a pick when turned on (Seven Graces: an attribute). */
  choice?: 'attribute';
  /**
   * Already applied by existing code (`proficiencies`, `choices`, `spellcasting`,
   * `fightingStyle`, `unarmoredDefense`, `enchanting`, `scrolls`, `poisons`, `shouts`,
   * `raceModifiers`, `birthsignModifiers`, `spellMastery`).
   */
  handledBy?: string;
  /** In-play features: why the app leaves it to the table. */
  reason?: string;
}

/** A feature with its effect: class features, tales, racial traits, birthsign features. */
export interface WithFeatureEffect {
  /** Slug of the name, unique within a class (with its subclasses and tales). */
  id: string;
  effect: FeatureEffect;
}
