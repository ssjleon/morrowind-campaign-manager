import { firstValueFrom, forkJoin } from 'rxjs';
import { Character, InventoryItem, Spell, WithId } from '../../../models';
import { CatalogEntry, CatalogIndex, indexCatalog } from '../../../rules/catalog';
import { withCustomEntries } from '../../../rules/custom-items';
import { RulesDataService } from '../../../services/rules-data.service';
import { SheetData, SheetState } from './derive';
import { PARCHMENT_ID } from './enchanting';

/**
 * What the character sheet and the DM's party cards both need to run deriveSheet: the rules
 * data, the play state picked from the character document, and the catalog. One place, so the
 * party cards never work a number out differently from the sheet.
 */

/** The 8 rules data files the sheet uses (cached by RulesDataService). */
export function loadSheetData(rulesData: RulesDataService): Promise<SheetData> {
  return firstValueFrom(
    forkJoin({
      races: rulesData.load('races'),
      classes: rulesData.load('classes'),
      birthsigns: rulesData.load('birthsigns'),
      skills: rulesData.load('skills'),
      spells: rulesData.load('spells'),
      weapons: rulesData.load('weapons'),
      armor: rulesData.load('armor'),
      rules: rulesData.load('rules'),
    }),
  ).then((files) => ({
    ...files,
    races: files.races.races,
    classes: files.classes.classes,
    casterTracks: files.classes.casterTracks,
    shouts: files.classes.shouts,
    birthsigns: files.birthsigns.birthsigns,
  }));
}

/** The play state of a (normalized) active character document. */
export function playStateOf(character: Character): SheetState {
  const {
    resources,
    gold,
    knownSpells,
    attributeDamage,
    effects,
    conditions,
    addedDefenses,
    powerUses,
    notes,
    learnedIngredientEffects,
    weaponPoisons,
    activeFeatures,
    tempHealth,
    deathSaves,
  } = character;
  return {
    resources,
    gold,
    knownSpells,
    attributeDamage,
    effects,
    conditions,
    addedDefenses,
    powerUses,
    notes,
    learnedIngredientEffects,
    weaponPoisons,
    activeFeatures,
    tempHealth,
    deathSaves,
  };
}

/** The sheet's catalog: the entries, plus one entry per player-made item. */
export function sheetCatalog(
  entries: readonly CatalogEntry[],
  items: readonly WithId<InventoryItem>[],
  spellsById: ReadonlyMap<string, Spell>,
): CatalogIndex {
  return withCustomEntries(indexCatalog(entries), items, spellsById);
}

/** Whether an item needs items.json (enchanted, clothing, potions...) in the catalog. */
export function needsFullCatalog(
  items: readonly WithId<InventoryItem>[],
  catalog: CatalogIndex,
): boolean {
  return items.some((i) =>
    // A custom item carries its own stats; only a copied Armory enchantment is looked up.
    // Eating and brewing need the potion tables, which come with it too.
    i.custom
      ? (i.custom.enchantment?.from === 'armory' && !catalog.has(i.custom.enchantment.itemId)) ||
        ((i.custom.category === 'ingredient' || i.custom.category === 'tool') &&
          !catalog.has(PARCHMENT_ID))
      : !catalog.has(i.catalogId),
  );
}
