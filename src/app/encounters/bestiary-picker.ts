import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { BESTIARY_KINDS, BestiaryEntry, BestiaryKind, searchBestiary } from '../campaigns/bestiary';
import { formatBonus } from '../rules/roll-parts';
import { BestiaryService } from './bestiary.service';

/** Results shown at once; typing narrows them. */
const SHOWN = 25;

/**
 * The Bestiary search (creatures.json: creatures, NPC template ranks, named NPCs): text,
 * kind, the first 25 matches. Picking one emits it. Used by Add enemies (pick one, then how
 * many) and the prepared encounter editor (each pick adds one). Loads the Bestiary on first use.
 */
@Component({
  selector: 'app-bestiary-picker',
  template: `
    @switch (bestiary.state()) {
      @case ('error') {
        <p class="problem" role="alert">Couldn't load the Bestiary.</p>
        <button type="button" class="small" (click)="bestiary.load()">Try again</button>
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
                [class.selected]="selected() === e.key"
                [attr.aria-pressed]="selected() === undefined ? null : selected() === e.key"
                [attr.aria-label]="actionLabel() ? actionLabel() + ' ' + e.name : null"
                (click)="picked.emit(e)"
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
      }
      @default {
        <p class="muted" role="status">Loading the Bestiary…</p>
      }
    }
  `,
  styleUrl: './bestiary-picker.scss',
})
export class BestiaryPicker implements OnInit {
  protected readonly bestiary = inject(BestiaryService);
  protected readonly kinds = BESTIARY_KINDS;
  protected readonly bonus = formatBonus;

  /** The picked entry's key (a pressed button); leave undefined when a pick is an action. */
  readonly selected = input<string | null | undefined>(undefined);
  /** For action picks: the screen-reader label's verb ("Add" → "Add Cliff Racer"). */
  readonly actionLabel = input<string | null>(null);
  readonly picked = output<BestiaryEntry>();

  protected readonly text = signal('');
  protected readonly kind = signal<BestiaryKind | ''>('');

  protected readonly results = computed(() => {
    const all = searchBestiary(this.bestiary.entries() ?? [], this.text(), this.kind());
    return { total: all.length, shown: all.slice(0, SHOWN) };
  });

  ngOnInit(): void {
    void this.bestiary.load();
  }
}
