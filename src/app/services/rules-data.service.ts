import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import {
  ArmorData,
  BirthsignsData,
  ClassesData,
  CreaturesData,
  ItemsData,
  RacesData,
  RulesData,
  SkillsData,
  SpellsData,
  WeaponsData,
} from '../models';

/** Maps each file name in public/data/ to the type of its contents. */
export interface RulesDataFiles {
  rules: RulesData;
  skills: SkillsData;
  races: RacesData;
  birthsigns: BirthsignsData;
  classes: ClassesData;
  spells: SpellsData;
  weapons: WeaponsData;
  armor: ArmorData;
  items: ItemsData;
  creatures: CreaturesData;
}

export type RulesDataFileName = keyof RulesDataFiles;

/**
 * Loads the read-only rules data from public/data/ (served at /data/*.json).
 *
 * Each file is downloaded at most once: the first call starts the request and every
 * later call shares the same result (`shareReplay`). If a request fails, the error goes
 * to the subscribers and the next call tries again.
 *
 * In a component, turn the Observable into a signal with loading and error states:
 *   races = rxResource({ stream: () => inject(RulesDataService).load('races') });
 */
@Injectable({ providedIn: 'root' })
export class RulesDataService {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<RulesDataFileName, Observable<unknown>>();

  load<K extends RulesDataFileName>(file: K): Observable<RulesDataFiles[K]> {
    let request = this.cache.get(file) as Observable<RulesDataFiles[K]> | undefined;
    if (!request) {
      request = this.http.get<RulesDataFiles[K]>(`/data/${file}.json`).pipe(shareReplay(1));
      this.cache.set(file, request);
    }
    return request;
  }
}
