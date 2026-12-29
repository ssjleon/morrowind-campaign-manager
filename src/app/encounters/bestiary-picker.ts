import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import {
  BESTIARY_KINDS,
  bestiaryOptions,
  BestiaryEntry,
  BestiaryFilters,
  filterBestiary,
  NO_FILTERS,
} from '../campaigns/bestiary';
import { formatBonus } from '../rules/roll-parts';
import { bestiaryColorClass, expansionClass } from '../shared/bestiary-color';
import { BestiaryService } from './bestiary.service';
import { StatBlockDialogService } from './stat-block-dialog';

/** Results shown at once; typing narrows them. */
const SHOWN = 25;

/**
 * The Bestiary search (creatures.json: creatures, NPC template ranks, named NPCs): name
 * words together with kind, the book's chapter (group), type (creature type or class),
 * level range and game; the first 25 matches, each with its type in the book's colour,
 * level, AC, Health and initiative, and a Stat block button (read only). Picking one emits
 * it. Used by Add enemies (pick one, then how many) and the prepared encounter editor (each
 * pick adds one). Loads the Bestiary on first use.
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
        @let o = options();
        <div class="filters">
          <label class="search">
            Search
            <input
              type="search"
              placeholder="e.g. cliff racer"
              [value]="f().text"
              (input)="set('text', $any($event.target).value)"
            />
          </label>
          <label>
            Kind
            <select [value]="f().kind" (change)="setKind($any($event.target).value)">
              <option value="">All</option>
              @for (k of kinds(); track k.id) {
                <option [value]="k.id">{{ k.label }}</option>
              }
            </select>
          </label>
          <label>
            Group
            <select [value]="f().group" (change)="setGroup($any($event.target).value)">
              <option value="">All</option>
              @for (g of o.groups; track g.id) {
                <option [value]="g.id" [selected]="g.id === f().group">{{ g.label }}</option>
              }
            </select>
          </label>
          <label>
            Type
            <select [value]="f().type" (change)="set('type', $any($event.target).value)">
              <option value="">All</option>
              @if (o.types.creature.length) {
                <optgroup label="Creature types">
                  @for (t of o.types.creature; track t) {
                    <option [value]="t" [selected]="t === f().type">{{ t }}</option>
                  }
                </optgroup>
              }
              @if (o.types.people.length) {
                <optgroup label="People (class)">
                  @for (t of o.types.people; track t) {
                    <option [value]="t" [selected]="t === f().type">{{ t }}</option>
                  }
                </optgroup>
              }
            </select>
          </label>
          <label class="level">
            Level from
            <input
              type="number"
              inputmode="numeric"
              min="1"
              max="20"
              step="1"
              [value]="f().levelMin ?? ''"
              (input)="setLevel('levelMin', $any($event.target).value)"
            />
          </label>
          <label class="level">
            to
            <input
              type="number"
              inputmode="numeric"
              min="1"
              max="20"
              step="1"
              [value]="f().levelMax ?? ''"
              (input)="setLevel('levelMax', $any($event.target).value)"
            />
          </label>
          <label>
            Game
            <select [value]="f().game" (change)="set('game', $any($event.target).value)">
              <option value="">All</option>
              <option value="base">Morrowind</option>
              <option value="Tribunal">Tribunal</option>
              <option value="Bloodmoon">Bloodmoon</option>
            </select>
          </label>
          @if (filtered()) {
            <button type="button" class="small" (click)="clear()">Clear filters</button>
          }
        </div>
        <p class="count" role="status">
          {{ results().total }} {{ results().total === 1 ? 'match' : 'matches' }}
          @if (results().total > results().shown.length) {
            · showing {{ results().shown.length }}, type to narrow
          }
        </p>
        <ul class="results">
          @for (e of results().shown; track e.key) {
            <li [class]="colorOf(e)">
              <button
                type="button"
                class="pick"
                [class.selected]="selected() === e.key"
                [attr.aria-pressed]="selected() === undefined ? null : selected() === e.key"
                [attr.aria-label]="actionLabel() ? actionLabel() + ' ' + e.name : null"
                (click)="picked.emit(e)"
              >
                <span class="name">{{ e.name }}</span>
                <span class="line">
                  <span class="type">{{ e.typeLine }}</span>
                  <span class="sub"> · {{ groupOf(e) }}</span>
                  @if (e.expansion) {
                    <span class="sub"> · </span>
                    <span [class]="'tag ' + expansionOf(e)">{{ e.expansion }}</span>
                  }
                </span>
                <span class="sub stats">
                  Level {{ e.level }} · AC {{ e.ac }} · Health {{ e.health }} · Init
                  {{ bonus(e.initiativeMod) }}{{ e.advantage ? ', advantage' : '' }}
                </span>
              </button>
              <button type="button" class="small block" (click)="openBlock(e)">
                Stat block<span class="visually-hidden">: {{ e.name }}</span>
              </button>
            </li>
          } @empty {
            <li class="none">Nothing matches. Clear a filter or change the search.</li>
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
  private readonly blocks = inject(StatBlockDialogService);
  protected readonly bonus = formatBonus;

  /** The picked entry's key (a pressed button); leave undefined when a pick is an action. */
  readonly selected = input<string | null | undefined>(undefined);
  /** For action picks: the screen-reader label's verb ("Add" → "Add Cliff Racer"). */
  readonly actionLabel = input<string | null>(null);
  /** Only these entries are offered (a character taking over a creature); null: all of them. */
  readonly allowed = input<((entry: BestiaryEntry) => boolean) | null>(null);
  readonly picked = output<BestiaryEntry>();

  private readonly entries = computed(() => {
    const allowed = this.allowed();
    const all = this.bestiary.entries() ?? [];
    return allowed ? all.filter(allowed) : all;
  });
  protected readonly kinds = computed(() =>
    BESTIARY_KINDS.filter((k) => this.entries().some((e) => e.kind === k.id)),
  );

  protected readonly f = signal<BestiaryFilters>(NO_FILTERS);

  protected readonly options = computed(() => bestiaryOptions(this.entries(), this.f()));

  protected readonly filtered = computed(() => {
    const { text, ...rest } = this.f();
    return Object.values(rest).some((v) => v !== '' && v !== null);
  });

  protected readonly results = computed(() => {
    const all = filterBestiary(this.entries(), this.f());
    return { total: all.length, shown: all.slice(0, SHOWN) };
  });

  ngOnInit(): void {
    void this.bestiary.load();
  }

  protected set<K extends keyof BestiaryFilters>(key: K, value: BestiaryFilters[K]): void {
    this.f.update((f) => ({ ...f, [key]: value }));
  }

  /** A new kind or group keeps the type only when it still exists there. */
  protected setKind(kind: BestiaryFilters['kind']): void {
    this.f.update((f) => this.keepValid({ ...f, kind }));
  }

  protected setGroup(group: BestiaryFilters['group']): void {
    this.f.update((f) => this.keepValid({ ...f, group }));
  }

  private keepValid(f: BestiaryFilters): BestiaryFilters {
    const o = bestiaryOptions(this.entries(), f);
    const group = o.groups.some((g) => g.id === f.group) ? f.group : '';
    const types = bestiaryOptions(this.entries(), { ...f, group }).types;
    const type = [...types.creature, ...types.people].includes(f.type) ? f.type : '';
    return { ...f, group, type };
  }

  protected setLevel(key: 'levelMin' | 'levelMax', text: string): void {
    const n = Number(text);
    this.set(key, text.trim() === '' || !Number.isFinite(n) ? null : Math.round(n));
  }

  protected clear(): void {
    this.f.update((f) => ({ ...NO_FILTERS, text: f.text }));
  }

  protected colorOf(e: BestiaryEntry): string {
    return bestiaryColorClass(e.color);
  }

  protected expansionOf(e: BestiaryEntry): string {
    return `tag ${expansionClass(e.expansion)}`;
  }

  protected groupOf(e: BestiaryEntry): string {
    return e.subtitle.split(' · ')[0];
  }

  protected openBlock(e: BestiaryEntry): void {
    const block = this.bestiary.block(e.key);
    if (block) this.blocks.open(block, true);
  }
}
