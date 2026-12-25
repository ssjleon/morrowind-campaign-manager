import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BestiaryEntry } from '../campaigns/bestiary';
import { BestiaryBook, bestiaryBook } from '../campaigns/npc-race';
import { EnemyBlock } from '../campaigns/stat-block';
import { RulesDataService } from '../services/rules-data.service';

/**
 * The Bestiary as one searchable list (campaigns/bestiary.ts), loaded once when the DM first
 * needs it (Add enemies, the prepared encounter editor, loading one): creatures.json is
 * about 440 KB, so it is never part of a page's first load. With it come the files an NPC's
 * race needs (races, classes, skills).
 */
@Injectable({ providedIn: 'root' })
export class BestiaryService {
  private readonly rulesData = inject(RulesDataService);
  private pending: Promise<BestiaryEntry[] | null> | null = null;

  private readonly book = signal<BestiaryBook | null>(null);
  readonly entries = computed(() => this.book()?.entries ?? null);
  /** The ten races, for the race select. */
  readonly races = computed(() => this.book()?.races ?? []);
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
      const [creatures, races, classes, skills] = await Promise.all([
        firstValueFrom(this.rulesData.load('creatures')),
        firstValueFrom(this.rulesData.load('races')),
        firstValueFrom(this.rulesData.load('classes')),
        firstValueFrom(this.rulesData.load('skills')),
      ]);
      const book = bestiaryBook(creatures, { races, classes, skills });
      this.book.set(book);
      this.state.set('ready');
      return book.entries;
    } catch {
      this.state.set('error');
      return null;
    } finally {
      this.pending = null;
    }
  }

  /**
   * A key's entry, a template with a race too ("npc:guard:1:orc:female"): never look a key up
   * in `entries()`, which only has the ones without. Null: not loaded, or gone.
   */
  entry(key: string): BestiaryEntry | null {
    return this.book()?.entry(key) ?? null;
  }

  /** The full stat block of a Bestiary key, once loaded (null: not loaded, or gone). */
  block(key: string): EnemyBlock | null {
    return this.book()?.block(key) ?? null;
  }
}
