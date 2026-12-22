/**
 * What an inventory action writes (SheetStore.commitInventory ->
 * CharacterBackend.commitInventory): kept pure so the Firestore rules tests
 * (firestore-tests/) send exactly what the sheet sends.
 */
import type { InventoryBatch } from '../../../services/character-backend';
import { Character, journalWrite, NewLogEntry, WithId } from '../../../models';
import { resetDeathSaves } from './actions';
import { InventoryCommit } from './armory-actions';
import { SheetState } from './derive';

/**
 * The play state the action changes (the whole state when given, then gold, learned effects,
 * weapon poisons, effects); may be empty.
 */
export function inventoryPatch(commit: InventoryCommit): Partial<SheetState> {
  const patch: Partial<SheetState> = commit.state ? { ...commit.state } : {};
  if (commit.gold !== undefined) patch.gold = commit.gold;
  if (commit.learned !== undefined) patch.learnedIngredientEffects = commit.learned;
  if (commit.poisons !== undefined) patch.weaponPoisons = commit.poisons;
  if (commit.effects !== undefined) patch.effects = commit.effects;
  if (commit.addedDefenses !== undefined) patch.addedDefenses = commit.addedDefenses;
  if (commit.resources !== undefined) patch.resources = commit.resources;
  return patch;
}

/**
 * The batch for an inventory action: the item writes, the whole play state with the patch
 * (only when the action changes it), and the journal entry.
 */
export function inventoryWrite(
  character: WithId<Character>,
  state: SheetState,
  commit: InventoryCommit,
  uid: string,
): { batch: InventoryBatch; log: { path: [string, ...string[]]; entry: NewLogEntry } } {
  const patch = inventoryPatch(commit);
  // Healing in the batch (Meditation's short rest) clears the death saves.
  const after = Object.keys(patch).length
    ? resetDeathSaves({ ...state, ...patch }, commit.log)
    : { state: undefined, log: commit.log };
  return {
    batch: { create: commit.create, update: commit.update, remove: commit.remove, playState: after.state },
    log: journalWrite(character, after.log, uid),
  };
}
