import { Component, computed, inject, OnInit, signal } from '@angular/core';
import {
  BESTIARY_KINDS,
  BestiaryEntry,
  BestiaryKind,
  searchBestiary,
} from '../../campaigns/bestiary';
import { MAX_ADD } from '../../campaigns/encounter-actions';
import { formatBonus } from '../../rules/roll-parts';
import { EncounterStore } from './encounter-store';

/** Results shown at once; typing narrows them. */
const SHOWN = 25;

/**
 * Adding enemies from the Bestiary (creatures.json: creatures, NPC template ranks, named
 * NPCs): search, pick one, how many, Add. Each one's initiative is rolled (d20 + Agility mod,
 * advantage with Feral Instinct), several of the same are numbered, and all start hidden
 * from players.
 */
@Component({
  selector: 'app-add-enemies',
  template: `
    @switch (store.bestiaryState()) {
      @case ('error') {
        <p class="problem" role="alert">Couldn't load the Bestiary.</p>
        <button type="button" class="small" (click)="store.loadBestiary()">Try again</button>
      }
      @case ('ready') {
        <div class="filters">
          <label>
            Search
            <input
              type="search"
              placeholder="e.g. cliff racer"
              [value]="text()"
              (input)="text.set($any($event.target).value)"
            />
          </label>
          <label>
            Kind
            <select (change)="kind.set($any($event.target).value)">
              <option value="">All</option>
              @for (k of kinds; track k.id) {
                <option [value]="k.id">{{ k.label }}</option>
              }
            </select>
          </label>
        </div>
        <p class="count" role="status">
          {{ results().total }} {{ results().total === 1 ? 'match' : 'matches' }}
          @if (results().total > results().shown.length) {
            · showing {{ results().shown.length }}, type to narrow
          }
        </p>
        <ul class="results">
          @for (e of results().shown; track e.key) {
            <li>
              <button
                type="button"
                class="pick"
                [class.selected]="picked()?.key === e.key"
                [attr.aria-pressed]="picked()?.key === e.key"
                (click)="picked.set(e)"
              >
                <span class="name">{{ e.name }}</span>
                <span class="sub"
                  >{{ e.subtitle }} · initiative {{ bonus(e.initiativeMod)
                  }}{{ e.advantage ? ', advantage' : '' }}</span
                >
              </button>
            </li>
          }
        </ul>
        @if (picked(); as p) {
          <form class="add" novalidate (submit)="$event.preventDefault(); add(p)">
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
      }
      @default {
        <p class="muted" role="status">Loading the Bestiary…</p>
      }
    }
  `,
  styleUrl: './add-enemies.scss',
})
export class AddEnemies implements OnInit {
  protected readonly store = inject(EncounterStore);
  protected readonly kinds = BESTIARY_KINDS;
  protected readonly max = MAX_ADD;
  protected readonly bonus = formatBonus;

  protected readonly text = signal('');
  protected readonly kind = signal<BestiaryKind | ''>('');
  protected readonly picked = signal<BestiaryEntry | null>(null);
  protected readonly count = signal('1');
  protected readonly problem = signal<string | null>(null);

  protected readonly results = computed(() => {
    const all = searchBestiary(this.store.bestiary() ?? [], this.text(), this.kind());
    return { total: all.length, shown: all.slice(0, SHOWN) };
  });

  ngOnInit(): void {
    void this.store.loadBestiary();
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
