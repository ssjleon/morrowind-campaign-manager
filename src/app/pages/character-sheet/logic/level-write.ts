/**
 * What a level change writes (SheetStore.changeLevel -> CharacterBackend.saveLevel): kept
 * pure so the Firestore rules tests (firestore-tests/) send exactly what the sheet sends.
 */
import type { LevelSave } from '../../../services/character-backend';
import { Character, journalWrite, NewLogEntry, WithId } from '../../../models';
import { SheetState } from './derive';
import { LevelChange } from './level-wizard';

/**
 * The batch for a level change: the level fields, the play state as it is now with the
 * new resources, and the journal entry.
 */
export function levelWrite(
  character: WithId<Character>,
  stateBefore: SheetState,
  change: LevelChange,
  uid: string,
): { save: LevelSave; log: { path: [string, ...string[]]; entry: NewLogEntry } } {
  return {
    save: {
      level: change.level,
      levelHistory: change.levelHistory,
      rememberedLevels: change.rememberedLevels,
      playState: { ...stateBefore, resources: change.state.resources },
    },
    log: journalWrite(character, change.log, uid),
  };
}
