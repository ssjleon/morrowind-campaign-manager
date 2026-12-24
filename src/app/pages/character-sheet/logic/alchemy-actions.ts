/**
 * Alchemy and poisons on the sheet, as pure functions: eating an ingredient, brewing a
 * potion, renaming it, coating a weapon, wiping it, and what a hit spends (a Strikes use,
 * a poison). Each returns one batch (InventoryCommit) with its log line, or a problem.
 */
import {
  checkLine,
  BREWED_POTION_ID,
  BrewedPotion,
  InventoryItem,
  InventoryItemChange,
  PotionEffect,
  WeaponPoison,
  WithId,
} from '../../../models';
import {
  eatenEffect,
  LearnedEffects,
  learnAfterBrew,
  learnByEating,
  MAX_INGREDIENTS,
  MIN_INGREDIENTS,
  potionEffectText,
  PotionTable,
  suggestedPotionName,
} from '../../../rules/alchemy';
import { CatalogEntry } from '../../../rules/catalog';
import { nameProblem } from '../../../rules/enchanting';
import { coatAction, coatProblem, coatWeapon, withoutPoison } from '../../../rules/poisons';
import { spendStrike, Strike } from '../../../rules/strikes';
import { hasSave, OverchargeChoice, overchargeText } from '../../../rules/overcharge';
import { countedName, countProblem, InventoryCommit, InventoryResult, takeFrom } from './armory-actions';

type Docs = readonly WithId<InventoryItem>[];

function itemLine(text: string, detail: string | null = null): InventoryCommit['log'] {
  return { kind: 'item', text, detail, flag: null };
}

/** Joins several takeFrom() results into one batch's updates and removals. */
function merged(
  parts: Pick<InventoryCommit, 'update' | 'remove'>[],
): Pick<InventoryCommit, 'update' | 'remove'> {
  return {
    update: parts.flatMap((p) => p.update ?? []),
    remove: parts.flatMap((p) => p.remove ?? []),
  };
}

// ---------------------------------------------------------------- eating

/**
 * Eating an ingredient (a bonus action each): `count` go, its first effect works at Bargain
 * strength (the player applies it) and is learned.
 */
export function eatIngredient(
  entry: CatalogEntry,
  docs: Docs,
  learned: LearnedEffects,
  table: PotionTable,
  characterName: string,
  count = 1,
): { result: InventoryResult; effect: PotionEffect | null } {
  const first = entry.ingredientEffects?.[0];
  if (!first) return { result: { problem: `${entry.name} isn't an ingredient` }, effect: null };
  if (!docs.some((d) => d.quantity > 0)) {
    return { result: { problem: `No ${entry.name} left` }, effect: null };
  }
  const problem = countProblem('Eat', docs, count);
  if (problem) return { result: { problem }, effect: null };
  const effect = eatenEffect(first, table);
  return {
    effect,
    result: {
      commit: {
        ...takeFrom(docs, count),
        learned: learnByEating(learned, entry.id),
        log: itemLine(
          `${characterName} ate ${countedName(count, entry.name)}: ${first} (Bargain)`,
          potionEffectText(effect),
        ),
      },
    },
  };
}

// ---------------------------------------------------------------- brewing

/** An ingredient row picked for a brew. */
export interface BrewIngredient {
  entry: CatalogEntry;
  docs: Docs;
}

/** Why these ingredients can't be brewed, or null: 2-4 different ones, each in stock. */
export function brewPickProblem(picked: readonly BrewIngredient[]): string | null {
  if (picked.length < MIN_INGREDIENTS) return `Pick at least ${MIN_INGREDIENTS} ingredients`;
  if (picked.length > MAX_INGREDIENTS) return `Pick at most ${MAX_INGREDIENTS} ingredients`;
  if (new Set(picked.map((p) => p.entry.id)).size !== picked.length) {
    return 'Pick different ingredients';
  }
  if (picked.some((p) => !p.entry.ingredientEffects)) return 'Only ingredients can be brewed';
  if (picked.some((p) => !p.docs.some((d) => d.quantity > 0))) return 'An ingredient ran out';
  return null;
}

/**
 * The batch of a brew: one of each ingredient goes, whatever happens. On a success the
 * potion is a new inventory item (named from its main effect and quality) and every effect
 * in it is learned for every ingredient that has it. `potion` null means a failure:
 * `failure` says why (no shared effect, or the check).
 */
export function brewResult(input: {
  picked: readonly BrewIngredient[];
  potion: BrewedPotion | null;
  failure: string | null;
  /** The Alchemy check was rolled (ingredients that share nothing fail without one). */
  rolled: boolean;
  learned: LearnedEffects;
  characterName: string;
}): InventoryResult {
  const { picked, potion, learned, characterName } = input;
  const problem = brewPickProblem(picked);
  if (problem) return { problem };
  const taken = merged(picked.map((p) => takeFrom(p.docs, 1)));
  const names = picked.map((p) => p.entry.name).join(', ');
  const logLine = input.rolled ? checkLine : itemLine;
  if (!potion) {
    return {
      commit: {
        ...taken,
        log: logLine(`${characterName} brewed ${names} - failed, ingredients lost`, input.failure),
      },
    };
  }
  const name = suggestedPotionName(potion);
  const effectNames = potion.effects.map((e) => e.effect);
  return {
    commit: {
      ...taken,
      create: [
        {
          catalogId: BREWED_POTION_ID,
          quantity: 1,
          equipped: false,
          acquiredBy: 'added',
          pricePaid: null,
          usesSpent: 0,
          charge: null,
          soul: null,
          customName: name,
          customEnchantment: null,
          brew: potion,
        },
      ],
      learned: learnAfterBrew(
        learned,
        picked.map((p) => ({ id: p.entry.id, effects: p.entry.ingredientEffects ?? [] })),
        effectNames,
      ),
      log: logLine(
        `${characterName} brewed '${name}' (${effectNames.join(', ')}) - ${potion.quality}`,
        `From ${names}. ${potion.effects.map(potionEffectText).join('; ')}`,
      ),
    },
  };
}

/** Renames a brewed potion (1-40 characters). */
export function renameBrew(
  doc: WithId<InventoryItem>,
  oldName: string,
  newName: string,
  characterName: string,
): InventoryResult {
  if (!doc.brew) return { problem: 'Only a brewed potion can be renamed' };
  const problem = nameProblem(newName);
  if (problem) return { problem };
  const name = newName.trim();
  if (name === oldName) return { problem: 'That is its name already' };
  return {
    commit: {
      update: [{ id: doc.id, change: { customName: name } }],
      log: itemLine(`${characterName} renamed '${oldName}' to '${name}'`),
    },
  };
}

// ---------------------------------------------------------------- poisons

/**
 * Coating a melee weapon: one poison goes, the weapon carries it (replacing any other).
 * Takes an action, a bonus action with Poisoner.
 */
export function coatWeaponResult(input: {
  potion: CatalogEntry;
  potionDocs: Docs;
  weaponId: string;
  weaponName: string;
  coat: WeaponPoison;
  poisons: Record<string, WeaponPoison>;
  poisoner: boolean;
  characterName: string;
}): InventoryResult {
  const { potion, potionDocs, weaponId, weaponName, coat, poisons, characterName } = input;
  const info = potion.potion;
  if (!info) return { problem: `${potion.name} isn't a potion` };
  const problem = coatProblem({ name: potion.name, ...info });
  if (problem) return { problem };
  if (!potionDocs.some((d) => d.quantity > 0)) return { problem: `No ${potion.name} left` };
  const replaced = poisons[weaponId];
  return {
    commit: {
      ...takeFrom(potionDocs, 1),
      poisons: coatWeapon(poisons, weaponId, coat),
      log: itemLine(
        `${characterName} coated ${weaponName} with ${coat.name} (DC ${coat.dc}, ${coatAction(input.poisoner)})`,
        replaced ? `It replaces ${replaced.name}.` : null,
      ),
    },
  };
}

/** Wiping the poison off a weapon. */
export function wipePoison(
  weaponId: string,
  weaponName: string,
  poisons: Record<string, WeaponPoison>,
  characterName: string,
): InventoryResult {
  const poison = poisons[weaponId];
  if (!poison) return { problem: `${weaponName} has no poison on it` };
  return {
    commit: {
      poisons: withoutPoison(poisons, weaponId),
      log: itemLine(`${characterName} wiped ${poison.name} off ${weaponName}`),
    },
  };
}

// ---------------------------------------------------------------- a hit

/** What a hit spends: the Strikes use of the weapon or its ammunition, and its poison. */
export interface HitSpend {
  /** The batch to write, or null when nothing is spent. */
  commit: InventoryCommit | null;
  /** The strike goes off (a use was left). */
  strikeApplies: boolean;
  /** "no charge left" when the strike couldn't be spent. */
  strikeNote: string | null;
  /** The overcharge that went with the strike (its extra use spent); null when none. */
  overcharged: OverchargeChoice | null;
  /** Why an overcharge that was asked for didn't happen ("1 use left"). */
  overchargeNote: string | null;
}

export function hitSpend(input: {
  characterName: string;
  weaponName: string;
  weaponId: string;
  /** The Strikes source: the weapon itself, or the enchanted ammunition fired. */
  strike: { entry: CatalogEntry; docs: Docs; strike: Strike } | null;
  poisons: Record<string, WeaponPoison>;
  /** Overcharge Item: spend one extra use of the strike for dice twice or DC +2. */
  overcharge?: OverchargeChoice | null;
}): HitSpend {
  const { characterName, weaponName, weaponId, strike, poisons } = input;
  const asked = (strike && input.overcharge) || null;
  const update: { id: string; change: InventoryItemChange }[] = [];
  const remove: string[] = [];
  const lines: string[] = [];
  let strikeApplies = false;
  let strikeNote: string | null = null;
  let overcharged: OverchargeChoice | null = null;
  let overchargeNote: string | null = null;

  if (strike) {
    // Overcharged: two uses at once; with only one left the strike goes off without it.
    let spent = asked ? spendStrike(strike.entry, strike.docs, 2) : null;
    if (spent && !spent.ok) {
      overchargeNote = `Not overcharged: ${strike.entry.name} has ${spent.reason}`;
      spent = null;
    } else if (spent) overcharged = asked;
    spent ??= spendStrike(strike.entry, strike.docs);
    if (spent.ok) {
      strikeApplies = true;
      update.push(...spent.update);
      remove.push(...spent.remove);
      const what = strike.strike.rolls.map((r) => r.label).join(' and ') || 'its enchantment';
      const how = overcharged
        ? ` (overcharged: ${overchargeText(overcharged, strikeDC(strike.entry))})`
        : '';
      lines.push(`${strike.entry.name} strike${how}: ${what}, ${spent.leftText}`);
    } else {
      overchargeNote = null;
      strikeNote = `${strike.entry.name}: ${spent.reason}`;
    }
  }

  const poison = poisons[weaponId];
  if (poison)
    lines.push(`${characterName}'s ${weaponName} hit with ${poison.name} (DC ${poison.dc})`);

  if (!lines.length)
    return { commit: null, strikeApplies, strikeNote, overcharged, overchargeNote };
  return {
    commit: {
      update,
      remove,
      ...(poison ? { poisons: withoutPoison(poisons, weaponId) } : {}),
      log: itemLine(lines.join('. ')),
    },
    strikeApplies,
    strikeNote,
    overcharged,
    overchargeNote,
  };
}

/** A Strikes enchantment's save DC when its text has a save; null otherwise. */
export function strikeDC(entry: CatalogEntry): number | null {
  const e = entry.enchantment;
  return e && hasSave(e.text) ? e.saveDC : null;
}
