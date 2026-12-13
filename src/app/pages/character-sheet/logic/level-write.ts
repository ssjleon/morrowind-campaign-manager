/**
 * What a level change writes (SheetStore.changeLevel -> CharacterBackend.saveLevel): kept
 * pure so the Firestore rules tests (firestore-tests/) send exactly what the sheet sends.
 */
import type { LevelSave } from '../../../services/character-backend';
import { Character, journalWrite, NewLogEntry, WithId } from '../../../models';
import { resetDeathSaves } from './actions';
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
  // Levelling up at 0 Health raises it above 0: the death saves go.
  const { state: playState, log } = resetDeathSaves(
    { ...stateBefore, resources: change.state.resources },
    change.log,
  );
  return {
    save: {
      level: change.level,
      levelHistory: change.levelHistory,
      rememberedLevels: change.rememberedLevels,
      playState,
    },
    log: journalWrite(character, log, uid),
  };
}
