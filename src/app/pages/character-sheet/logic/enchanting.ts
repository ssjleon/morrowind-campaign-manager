/**
 * Enchanting an item or writing a scroll with a filled soul gem, as one inventory batch
 * (the made item or scroll, the item or parchment it came from, the gem, the log line).
 * The numbers come from rules/enchanting.ts. Pure: tested without Angular.
 */
import {
  checkLine,
  CustomEnchantment,
  CustomEnchantmentKind,
  InventoryItem,
  NewInventoryItem,
  Spell,
  WithId,
} from '../../../models';
import { isPiece } from '../../../rules/ammunition';
import { CatalogEntry } from '../../../rules/catalog';
import {
  ammoPieces,
  BoundSpell,
  boundSpellText,
  choiceText,
  enchantableProblem,
  enchantDC,
  EnchantFeatures,
  enchantUses,
  fullChargeFor,
  fullChoice,
  constantMinSoul,
  MAX_NAME_LENGTH,
  isParchment,
  KIND_LABEL,
  kindOptions,
  Maker,
  makerSaveDC,
  makerSpellAttack,
  nameProblem,
  spellFitProblem,
  totalCost,
} from '../../../rules/enchanting';
import { gemSpent, InventoryResult, splitOff, takeFrom } from './armory-actions';

export interface EnchantInput {
  gem: CatalogEntry;
  gemDoc: WithId<InventoryItem>;
  /** The item (or Blank Parchment) and its row's documents, largest first. */
  item: CatalogEntry;
  itemDocs: readonly WithId<InventoryItem>[];
  kind: CustomEnchantmentKind;
  /** One or two spells the character knows, at the chosen strength and duration. */
  spells: readonly BoundSpell[];
  name: string;
  maker: Maker;
  features: EnchantFeatures;
}

/** What the dialog shows before rolling, with the first problem (Enchant is disabled). */
export interface EnchantPreview {
  /** The soul's value (+ one use with Master Enchanter). */
  charge: number;
  /** Cost per use; null while a choice is invalid. */
  cost: number | null;
  /** Uses; null for Constant (always on). */
  uses: number | null;
  /** Ammunition: how many pieces get enchanted. */
  pieces: number | null;
  saveDC: number;
  spellAttack: number;
  /** The Enchant check DC. */
  dc: number;
  problem: string | null;
}

function total(docs: readonly WithId<InventoryItem>[]): number {
  return docs.reduce((sum, d) => sum + d.quantity, 0);
}

const topRank = (spells: readonly BoundSpell[]) =>
  Math.max(1, ...spells.map((s) => s.spell.levelRank));

/**
 * The documents the item is taken from: one only for a custom item, whose new document names
 * the one it came from (firestore.rules).
 */
function sourceDocs(input: EnchantInput): WithId<InventoryItem>[] {
  const docs = [...input.itemDocs].sort((a, b) => b.quantity - a.quantity);
  return docs[0]?.custom ? docs.slice(0, 1) : docs;
}

export function enchantPreview(input: EnchantInput): EnchantPreview {
  const soul = input.gemDoc.soul ?? 0;
  const costResult = input.spells.length ? totalCost(input.spells, input.kind) : null;
  const cost = costResult && 'cost' in costResult ? costResult.cost : null;
  const charge = fullChargeFor(
    soul,
    cost ?? 0,
    input.features.masterEnchanter,
    input.features.deepCharge,
  );
  const uses = cost === null ? null : enchantUses(input.kind, charge, cost);
  // One enchanting covers a bundle of arrows, bolts, darts, stars or knives (Armory).
  const ammo = input.kind === 'strikes' && isPiece(input.item);
  const pieces = ammo && uses !== null ? ammoPieces(uses, total(sourceDocs(input))) : null;
  const preview: EnchantPreview = {
    charge,
    cost,
    uses: input.kind === 'constant' ? null : uses,
    pieces,
    saveDC: makerSaveDC(input.maker),
    spellAttack: makerSpellAttack(input.maker),
    dc: enchantDC({
      levelRank: topRank(input.spells),
      kind: input.kind,
      secondSpell: input.spells.length > 1,
    }),
    problem: null,
  };
  return { ...preview, problem: enchantProblem(input, preview, costResult) };
}

function enchantProblem(
  input: EnchantInput,
  preview: EnchantPreview,
  costResult: ReturnType<typeof totalCost> | null,
): string | null {
  const notEnchantable = enchantableProblem(input.item);
  if (notEnchantable) return notEnchantable;
  if (input.gemDoc.soul === null) return `This ${input.gem.name} is empty`;
  if (total(input.itemDocs) < 1) return `No ${input.item.name} left`;
  const kind = kindOptions(
    input.item,
    input.gemDoc.soul,
    constantMinSoul(input.features),
  ).find((k) => k.kind === input.kind);
  if (!kind?.ok) return kind?.reason ?? 'Pick a kind of enchantment';
  if (input.spells.length < 1) return 'Pick a spell you know';
  if (input.spells.length > 2) return 'At most two spells';
  if (input.spells.length === 2 && input.spells[0].spell.id === input.spells[1].spell.id) {
    return 'The second spell must be a different one';
  }
  for (const { spell } of input.spells) {
    const fit = spellFitProblem(input.item, spell, input.kind);
    if (fit) return fit;
  }
  if (costResult && 'problem' in costResult) return costResult.problem;
  if (preview.uses === 0 || preview.pieces === 0) {
    return `The soul is too weak: ${preview.charge} charge, ${preview.cost} per use`;
  }
  return nameProblem(input.name);
}

/** "Mother’s Kiss (2d6, Used, 4 uses)", "Firebite (1d8) and Frostbite (1d8) (Strikes, 2 uses)". */
function spellsWithKind(input: EnchantInput, preview: EnchantPreview): string {
  const extras = [KIND_LABEL[input.kind]];
  if (preview.uses !== null && input.kind !== 'scroll') {
    extras.push(`${preview.uses} use${preview.uses === 1 ? '' : 's'}`);
  }
  if (input.spells.length === 1) {
    const { spell, choice } = input.spells[0];
    const detail = [choiceText(choice), ...extras].filter(Boolean).join(', ');
    return `${spell.name} (${detail})`;
  }
  return `${input.spells.map(boundSpellText).join(' and ')} (${extras.join(', ')})`;
}

/**
 * The result of the Enchant check (rolled by the caller):
 * - success: the made item or scroll is created with its custom name and enchantment; one
 *   item (ammunition: as many pieces as the soul gives uses; one Blank Parchment) comes off
 *   its row; the gem is used up (Azura's Star emptied);
 * - failure: the gem breaks and the soul is lost (Azura's Star is just emptied; Soul Saver
 *   on 11+ keeps the soul in the gem); the item or parchment is kept, unchanged.
 */
export function enchantResult(
  input: EnchantInput,
  outcome: { success: boolean; soulSaved: boolean },
  characterName: string,
): InventoryResult {
  const preview = enchantPreview(input);
  if (preview.problem) return { problem: preview.problem };
  const name = input.name.trim();
  const scroll = isParchment(input.item);
  const pieces = preview.pieces ?? 1;
  const what = pieces > 1 ? `${pieces} × ${input.item.name}` : input.item.name;
  const spells = spellsWithKind(input, preview);

  if (!outcome.success) {
    const kept = outcome.soulSaved;
    const gem = gemSpent(input.gem, input.gemDoc, kept);
    const how = kept
      ? 'Soul Saver keeps the soul in the gem'
      : input.gem.reusableGem
        ? `the soul is lost, ${input.gem.name} is empty again`
        : 'the soul gem broke';
    const tried = scroll
      ? `${characterName} tried to write '${name}' with ${spells}`
      : `${characterName} tried to enchant ${what} as '${name}' with ${spells}`;
    return { commit: { ...gem, log: checkLine(`${tried} - failed, ${how}`) } };
  }

  const enchantment: CustomEnchantment = {
    kind: input.kind,
    spells: input.spells.map((s) => ({ ...s.choice })),
    fullCharge: preview.charge,
    costPerUse: preview.cost!,
    saveDC: preview.saveDC,
    spellAttack: preview.spellAttack,
  };
  const docs = sourceDocs(input);
  const taken = takeFrom(docs, pieces);
  const source = docs[0];
  const share =
    source.pricePaid === null ? null : Math.round((source.pricePaid / source.quantity) * pieces);
  const made: NewInventoryItem = {
    catalogId: source.catalogId,
    ...splitOff(source),
    quantity: pieces,
    equipped: false,
    acquiredBy: source.acquiredBy,
    pricePaid: source.acquiredBy === 'bought' ? share : null,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: name,
    customEnchantment: enchantment,
    brew: null,
    // Enchanting a damaged item doesn't repair it.
    ...(source.durability !== undefined ? { durability: source.durability } : {}),
  };
  const gem = gemSpent(input.gem, input.gemDoc);
  const text = scroll
    ? `${characterName} wrote '${name}' (DC ${preview.saveDC}) with ${spells} - success`
    : `${characterName} enchanted ${what} as '${name}' with ${spells} - success`;
  return {
    commit: {
      create: [made],
      update: [...(taken.update ?? []), ...(gem.update ?? [])],
      remove: [...(taken.remove ?? []), ...(gem.remove ?? [])],
      log: checkLine(text),
    },
  };
}

/** Blank Parchment in items.json: Scroll Hoard writes on it. */
export const PARCHMENT_ID = 'blank-parchment';

/**
 * Scroll Hoard (Enchanter 17): a free scroll of a known spell (Journeyman or lower) at full
 * strength, with no soul gem or check, written with the maker's DC and attack. It fades at the
 * next long rest (`fades`). The caller adds the feature's use (play state) to the batch.
 */
export function hoardScroll(spell: Spell, maker: Maker): NewInventoryItem {
  const choice = fullChoice(spell, 'scroll');
  const cost = totalCost([{ spell, choice }], 'scroll');
  const perUse = 'cost' in cost ? cost.cost : 1;
  return {
    catalogId: PARCHMENT_ID,
    quantity: 1,
    equipped: false,
    acquiredBy: 'added',
    pricePaid: null,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: spell.name.slice(0, MAX_NAME_LENGTH),
    customEnchantment: {
      kind: 'scroll',
      spells: [choice],
      fullCharge: perUse,
      costPerUse: perUse,
      saveDC: makerSaveDC(maker),
      spellAttack: makerSpellAttack(maker),
    },
    brew: null,
    fades: true,
  };
}
