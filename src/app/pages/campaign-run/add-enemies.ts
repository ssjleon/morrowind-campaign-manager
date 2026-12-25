import { Component, computed, inject, signal } from '@angular/core';
import { BestiaryEntry } from '../../campaigns/bestiary';
import { MAX_ADD } from '../../campaigns/encounter-actions';
import { BestiaryPicker } from '../../encounters/bestiary-picker';
import { BestiaryService } from '../../encounters/bestiary.service';
import { RaceSelect } from '../../encounters/race-select';
import { EncounterStore } from './encounter-store';

/**
 * Adding enemies from the Bestiary (creatures.json: creatures, NPC template ranks, named
 * NPCs): search, pick one, an NPC template's race ("Any race" until chosen), how many, Add. Each one's initiative is rolled (d20 + Agility mod,
 * advantage with Feral Instinct), several of the same are numbered, and all start hidden
 * from players.
 */
@Component({
  selector: 'app-add-enemies',
  imports: [BestiaryPicker, RaceSelect],
  template: `
    <app-bestiary-picker [selected]="base()?.key ?? null" (picked)="pick($event)" />
    @if (picked(); as p) {
      <form class="add" novalidate (submit)="$event.preventDefault(); add(p)">
        <app-race-select [key]="p.key" [of]="base()!.name" (keyChange)="key.set($event)" />
        <label>
          How many {{ p.name }}
          <input
            type="number"
            inputmode="numeric"
            min="1"
            [max]="max"
            step="1"
            [value]="count()"
            (input)="count.set($any($event.target).value)"
          />
        </label>
        <button type="submit" class="button-primary" [disabled]="!!store.busy()">
          {{ store.busy() === 'add' ? 'Adding…' : 'Roll initiative and add' }}
        </button>
        @if (problem(); as pr) {
          <p class="problem" role="alert">{{ pr }}</p>
        }
      </form>
    }
  `,
  styleUrl: './add-enemies.scss',
})
export class AddEnemies {
  protected readonly store = inject(EncounterStore);
  private readonly bestiary = inject(BestiaryService);
  protected readonly max = MAX_ADD;

  /** The entry picked in the search, and its key with the race chosen for it. */
  protected readonly base = signal<BestiaryEntry | null>(null);
  protected readonly key = signal('');
  protected readonly picked = computed(() => this.base() && this.bestiary.entry(this.key()));
  protected readonly count = signal('1');
  protected readonly problem = signal<string | null>(null);

  /** Every new pick starts at "Any race". */
  protected pick(entry: BestiaryEntry): void {
    this.base.set(entry);
    this.key.set(entry.key);
  }

  protected async add(entry: BestiaryEntry): Promise<void> {
    const count = Number(this.count());
    if (!Number.isInteger(count) || count < 1 || count > MAX_ADD) {
      return this.problem.set(`Enter how many, from 1 to ${MAX_ADD}.`);
    }
    this.problem.set(null);
    if (await this.store.addEnemies(entry, count)) this.count.set('1');
  }
}
