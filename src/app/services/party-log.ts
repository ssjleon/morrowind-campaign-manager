/**
 * The DM reads the party's own Journals (characters/{id}/log) for the "Player rolls" tab.
 * Read only: nothing is copied, and the rules let only the owner and the campaign's DM read them.
 * Logic-free. Firestore is imported statically: only lazy pages use this file.
 */
import { Injectable } from '@angular/core';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { ROLL_KINDS } from '../campaigns/player-rolls';
import { LogEntry, logCollectionPath, WithId } from '../models';
import { listen, toLogEntry } from './session-channels';

export interface PartyLogQuery {
  rollsOnly: boolean;
  max: number;
}

@Injectable({ providedIn: 'root' })
export class PartyLog {
  /**
   * Live: one character's newest `max` entries. `rollsOnly` needs the composite index log
   * (kind, createdAt) in firestore.indexes.json (the emulator doesn't check that).
   */
  watch(
    characterId: string,
    { rollsOnly, max }: PartyLogQuery,
    next: (entries: WithId<LogEntry>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          query(
            collection(db, ...logCollectionPath({ id: characterId, campaignId: null })),
            ...(rollsOnly ? [where('kind', 'in', [...ROLL_KINDS])] : []),
            orderBy('createdAt', 'desc'),
            limit(max),
          ),
          (snapshot) => next(snapshot.docs.map(toLogEntry)),
          error,
        ),
      error,
    );
  }
}
