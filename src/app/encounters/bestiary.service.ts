import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BestiaryEntry, bestiaryEntries } from '../campaigns/bestiary';
import { EnemyBlock, statBlockOf } from '../campaigns/stat-block';
import { CreaturesData } from '../models';
import { RulesDataService } from '../services/rules-data.service';

/**
 * The Bestiary as one searchable list (campaigns/bestiary.ts), loaded once when the DM first
 * needs it (Add enemies, the prepared encounter editor, loading one): creatures.json is
 * about 440 KB, so it is never part of a page's first load.
 */
@Injectable({ providedIn: 'root' })
export class BestiaryService {
  private readonly rulesData = inject(RulesDataService);
  private pending: Promise<BestiaryEntry[] | null> | null = null;

  readonly entries = signal<BestiaryEntry[] | null>(null);
  /** The data file itself, for the full stat blocks. */
  readonly data = signal<CreaturesData | null>(null);
  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  /** The list (loaded once), or null when it couldn't be loaded (Try again loads it again). */
  load(): Promise<BestiaryEntry[] | null> {
    if (this.entries()) return Promise.resolve(this.entries());
    this.pending ??= this.fetch();
    return this.pending;
  }

  private async fetch(): Promise<BestiaryEntry[] | null> {
    this.state.set('loading');
    try {
      const data = await firstValueFrom(this.rulesData.load('creatures'));
      const list = bestiaryEntries(data);
      this.data.set(data);
      this.entries.set(list);
      this.state.set('ready');
      return list;
    } catch {
      this.state.set('error');
      return null;
    } finally {
      this.pending = null;
    }
  }

  /** The full stat block of a Bestiary key, once loaded (null: not loaded, or gone). */
  block(key: string): EnemyBlock | null {
    const data = this.data();
    if (!data) return null;
    if (!this.blocks.has(key)) this.blocks.set(key, statBlockOf(data, key));
    return this.blocks.get(key)!;
  }

  private readonly blocks = new Map<string, EnemyBlock | null>();
}
