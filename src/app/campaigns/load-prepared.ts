/**
 * Loading a prepared encounter through the existing initiative writes (InitiativeBackend):
 * the steps from loadSteps (End, Start, then the enemies), the rolls, and one addEnemies
 * batch with the loaded list. The DM screen's EncounterStore and the rules tests
 * (firestore-tests/prepared.test.ts) both run it, so what the app writes is what the rules
 * were tested with. The backend is passed in; nothing here imports Firestore.
 */
import type {
  EnemyDetails,
  InitiativeEntry,
  LoadedEncounter,
  PreparedEncounter,
  WithId,
} from '../models';
import type { D20Roll } from '../rules/d20';
import type { InitiativeBackend } from '../services/initiative-backend';
import { BestiaryEntry } from './bestiary';
import { addEnemySpawns } from './encounter-actions';
import { loadedAfter, LoadStep } from './prepared-encounters';

export interface LoadInput {
  campaignId: string;
  prepared: WithId<PreparedEncounter>;
  /** From loadSteps. */
  steps: LoadStep[];
  /** Each enemy's Bestiary entry (resolveEnemies). */
  sources: BestiaryEntry[];
  /** The running encounter as the DM screen sees it (ignored when it starts afresh). */
  current: {
    entries: readonly WithId<InitiativeEntry>[];
    details: readonly WithId<EnemyDetails>[];
    lastEnemyNo: number;
    loaded: readonly LoadedEncounter[];
  };
  /** Rolls one enemy's initiative (rollCreatureInitiative). */
  roll: (source: BestiaryEntry) => D20Roll;
}

export interface LoadProgress {
  /** Start went through but the enemies didn't (yet): an empty encounter runs. */
  startedEmpty: boolean;
}

/**
 * Runs the load. `progress` is updated as it goes, so after a failure the caller can say
 * whether an empty encounter was left running. Returns the names and rolls added.
 */
export async function runLoad(
  backend: Pick<InitiativeBackend, 'endEncounter' | 'startEncounter' | 'newId' | 'addEnemies'>,
  input: LoadInput,
  progress: LoadProgress = { startedEmpty: false },
): Promise<{ name: string; roll: D20Roll }[]> {
  const { campaignId, prepared, steps, sources } = input;
  const fresh = steps.includes('start');
  for (const step of steps) {
    if (step === 'end') await backend.endEncounter(campaignId);
    if (step === 'start') {
      await backend.startEncounter(campaignId);
      progress.startedEmpty = true;
    }
  }
  if (!steps.includes('add')) return [];
  const rolls = sources.map((s) => input.roll(s));
  const ids = await Promise.all(rolls.map(() => backend.newId(campaignId)));
  const plan = addEnemySpawns({
    // A fresh encounter is empty, whatever the listeners have shown yet.
    entries: fresh ? [] : input.current.entries,
    details: fresh ? [] : input.current.details,
    lastEnemyNo: fresh ? 0 : input.current.lastEnemyNo,
    spawns: prepared.enemies.map((e, i) => ({
      source: sources[i],
      roll: rolls[i].total,
      id: ids[i],
      name: e.name,
      shown: e.shown,
    })),
  });
  const loaded = loadedAfter(fresh ? [] : input.current.loaded, fresh, {
    preparedId: prepared.id,
    name: prepared.name,
  });
  await backend.addEnemies(campaignId, plan.enemies, plan.changes, plan.lastEnemyNo, loaded);
  progress.startedEmpty = false;
  return plan.enemies.map((e, i) => ({ name: e.details.name, roll: rolls[i] }));
}
