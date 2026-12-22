import { Character, WithId } from '../../models';
import { DeathSaveStatus, deathSaveStatus } from '../../rules/death-saves';
import { PoolName, POOLS } from '../../rules/resources';
import { AfflictionBadge, afflictionBadges } from '../character-sheet/logic/affliction-badges';
import { SheetState, SheetView } from '../character-sheet/logic/derive';

/**
 * One party member's card on the DM's campaign page. Every number is read from the sheet's
 * own SheetView (deriveSheet), so the card always says what the player's sheet says.
 */
export interface PartyCardModel {
  /** Something the numbers are missing (the equipment couldn't be loaded). */
  note?: string;
  characterId: string;
  name: string;
  playerName: string;
  raceId: string;
  raceName: string;
  sex: Character['sex'];
  sexLabel: string;
  level: number;
  classId: string;
  className: string;
  subclassName: string | null;
  pools: { pool: PoolName; current: number; max: number }[];
  tempHealth: number;
  ac: number;
  passives: { name: string; total: number }[];
  badges: AfflictionBadge[];
  /** At 0 Health: the death saves and what they add up to; null above 0. */
  down: {
    successes: number;
    failures: number;
    status: DeathSaveStatus;
    massive: boolean;
  } | null;
}

export function partyCard(
  character: WithId<Character>,
  view: SheetView,
  state: SheetState,
  playerName: string,
): PartyCardModel {
  const health = view.pools.health.current;
  const saves = state.deathSaves;
  return {
    characterId: character.id,
    name: character.name,
    playerName,
    raceId: view.race.id,
    raceName: view.race.name,
    sex: character.sex,
    sexLabel: view.sexLabel,
    level: view.level,
    classId: view.cls.id,
    className: view.cls.name,
    subclassName: view.subclass?.name ?? null,
    pools: POOLS.map((pool) => ({
      pool,
      current: view.pools[pool].current,
      max: view.pools[pool].max,
    })),
    tempHealth: view.tempHealth,
    ac: view.ac.total,
    passives: view.passives.map((p) => ({ name: p.name, total: p.total })),
    badges: afflictionBadges(view, state),
    down:
      health === 0
        ? {
            successes: saves.successes,
            failures: saves.failures,
            status: deathSaveStatus(saves),
            massive: saves.massive,
          }
        : null,
  };
}

/** "Stable", "Dead" or "Dying", as the card's headline at 0 Health. */
export const DOWN_LABEL: Record<DeathSaveStatus, string> = {
  dying: 'Dying',
  stable: 'Stable',
  dead: 'Dead',
};
