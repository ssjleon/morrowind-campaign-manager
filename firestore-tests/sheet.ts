/**
 * The character sheet's inventory writes, as SheetStore.commitInventory sends them:
 * an action's InventoryResult (logic/armory-actions.ts, alchemy-actions.ts, enchanting.ts)
 * -> inventoryWrite -> CharacterBackend.commitInventory, one batch.
 */
import { Character, InventoryItem, WithId } from '../src/app/models';
import { changeGold } from '../src/app/pages/character-sheet/logic/actions';
import { InventoryResult } from '../src/app/pages/character-sheet/logic/armory-actions';
import { inventoryWrite } from '../src/app/pages/character-sheet/logic/inventory-write';
import { InventoryRow, inventoryRows } from '../src/app/pages/character-sheet/logic/items';
import { fullCatalog, sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { CatalogEntry, CatalogIndex } from '../src/app/rules/catalog';
import { withCustomEntries } from '../src/app/rules/enchanting';
import { CharacterBackend } from '../src/app/services/character-backend';
import { readCharacter } from './fixtures';

export const spellsById = new Map(sheetData.spells.spells.map((s) => [s.id, s]));

/** A catalog entry (items.json included) by id. */
export function entry(id: string): CatalogEntry {
  const found = fullCatalog.get(id);
  if (!found) throw new Error(`No catalog entry ${id}`);
  return found;
}

/** The character's inventory documents, as the sheet's listener gets them. */
export function inventoryOf(
  backend: CharacterBackend,
  characterId: string,
): Promise<WithId<InventoryItem>[]> {
  return new Promise((resolve, reject) => {
    let stop: (() => void) | null = null;
    stop = backend.watchInventory(
      characterId,
      (items) => {
        stop?.();
        resolve(items);
      },
      reject,
    );
  });
}

/** The sheet's catalog: the full catalog plus the player-made items (as SheetStore). */
export function catalogFor(items: readonly WithId<InventoryItem>[]): CatalogIndex {
  return withCustomEntries(fullCatalog, items, spellsById);
}

/** The Inventory row holding `catalogId` (a player-made item: its name). */
export async function rowOf(
  backend: CharacterBackend,
  characterId: string,
  match: string,
): Promise<InventoryRow> {
  const items = await inventoryOf(backend, characterId);
  const rows = inventoryRows(items, catalogFor(items));
  const row = rows.find((r) => r.docs[0].catalogId === match || r.name === match);
  if (!row) throw new Error(`No inventory row ${match}: ${rows.map((r) => r.name).join(', ')}`);
  return row;
}

/** Writes an action like SheetStore.commitInventory; returns the character afterwards. */
export async function commit(
  backend: CharacterBackend,
  character: WithId<Character>,
  result: InventoryResult,
): Promise<WithId<Character>> {
  if ('problem' in result) throw new Error(`The action refused: ${result.problem}`);
  const { batch, log } = inventoryWrite(
    character,
    stateOf(character),
    result.commit,
    character.ownerId,
  );
  await backend.commitInventory(character.id, batch, log);
  return readCharacter(backend, character.id);
}

/** The sheet's Gold control (changeGold), saved by the autosaver (savePlayState). */
export async function giveGold(
  backend: CharacterBackend,
  character: WithId<Character>,
  amount: number,
): Promise<WithId<Character>> {
  const result = changeGold(stateOf(character), amount);
  if ('problem' in result) throw new Error(result.problem);
  await backend.savePlayState(character.id, result.state);
  return readCharacter(backend, character.id);
}
