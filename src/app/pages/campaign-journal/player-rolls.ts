import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { mergeLogs, MergedLogs } from '../../campaigns/player-rolls';
import { CampaignMember, JOURNAL_PAGE, LogEntry, WithId } from '../../models';
import { CharacterBackend } from '../../services/character-backend';
import { PartyLog } from '../../services/party-log';

/**
 * The DM's "Player rolls": every current party member's own Journal together, live, newest first,
 * JOURNAL_PAGE at a time. Only reads. One listener per character; they run only while `active`
 * (the tab is open) and follow the members. A character that can't be read is named, and the
 * others still show.
 */
@Component({
  selector: 'app-player-rolls',
  template: `
    <p class="muted">
      What every player's sheet records, as it happens: rolls, casts, damage, rests and items. Only
      you see this list.
    </p>
    @if (members().length) {
      <div class="line">
        <label for="rolls-character">Character</label>
        <select id="rolls-character" (change)="pickCharacter($any($event.target).value)">
          <option value="" [selected]="!character()">The whole party</option>
          @for (m of members(); track m.characterId) {
            <option [value]="m.characterId" [selected]="m.characterId === character()">
              {{ nameOf(m) }}
            </option>
          }
        </select>
        <div class="line" role="group" aria-label="Show">
          <button
            type="button"
            class="button"
            [attr.aria-pressed]="!rollsOnly()"
            (click)="only(false)"
          >
            Everything
          </button>
          <button
            type="button"
            class="button"
            [attr.aria-pressed]="rollsOnly()"
            (click)="only(true)"
          >
            Rolls only
          </button>
        </div>
      </div>
    }
    @for (name of unreadable(); track name) {
      <p class="error" role="alert">Couldn't load {{ name }}'s entries.</p>
    }
    @if (unreadable().length) {
      <button type="button" class="button" (click)="retry()">Try again</button>
    }

    @if (!members().length) {
      <p class="muted">Nobody has joined yet. Players' rolls appear here once they do.</p>
    } @else if (!shown()) {
      <p class="muted" role="status">Loading the entries…</p>
    } @else if (!shown()!.entries.length) {
      @if (!unreadable().length) {
        <p class="muted">
          {{
            rollsOnly()
              ? 'No rolls yet.'
              : 'Nothing yet. What players do on their sheets appears here.'
          }}
        </p>
      }
    } @else {
      <ol [attr.aria-busy]="loading()">
        @for (e of shown()!.entries; track e.characterId + e.id) {
          <li [class.critical]="e.flag === 'critical'" [class.auto-miss]="e.flag === 'autoMiss'">
            <p class="by">
              <strong>{{ e.characterName }}</strong> ·
              <time [attr.datetime]="e.createdAt?.toISOString() ?? null">{{
                date(e.createdAt)
              }}</time>
              @if (e.flag) {
                <span class="flag">{{ e.flag === 'critical' ? 'Critical' : 'Natural 1' }}</span>
              }
            </p>
            <p class="what">{{ e.text }}</p>
            @if (e.detail) {
              <p class="detail">{{ e.detail }}</p>
            }
          </li>
        }
      </ol>
      @if (shown()!.hasMore) {
        <button type="button" class="button" [disabled]="loading()" (click)="older()">
          {{ loading() ? 'Loading…' : 'Load older' }}
        </button>
      }
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    select {
      max-width: 100%;
    }
    [aria-pressed='true'] {
      border-color: $color-brass-light;
      color: $color-heading;
      background: $color-highlight;
    }
    .muted {
      margin: 0 0 $space-3;
      color: $color-text-muted;
    }
    ol {
      @include plain-list;
      margin: $space-3 0;
    }
    ol + .button,
    .line + .muted {
      margin-top: $space-3;
    }
    li {
      padding: $space-2;
      border-top: 1px solid $color-brass-dark;
      border-left: 3px solid transparent;
      overflow-wrap: anywhere;
    }
    .critical {
      border-left-color: $color-critical;
    }
    .auto-miss {
      border-left-color: $color-auto-miss;
    }
    li p {
      margin: 0;
    }
    .by,
    .detail {
      color: $color-text-muted;
      font-size: $font-size-small;
    }
    .by strong,
    .flag {
      color: $color-heading;
    }
    .flag {
      margin-left: $space-2;
    }
    .error {
      color: $color-error-text;
    }
  `,
})
export class PlayerRolls {
  /** The campaign's current members. */
  readonly members = input.required<readonly CampaignMember[]>();
  /** The tab is open: only then is anything read. */
  readonly active = input.required<boolean>();

  private readonly log = inject(PartyLog);
  private readonly characters = inject(CharacterBackend);

  protected readonly rollsOnly = signal(false);
  private readonly picked = signal('');
  /** The character picked, while they are still in the party ('' = everyone). */
  protected readonly character = computed(() =>
    this.members().some((m) => m.characterId === this.picked()) ? this.picked() : '',
  );
  private readonly max = signal(JOURNAL_PAGE);
  private readonly attempt = signal(0);
  /** The characters read now, as text so that an unrelated campaign change restarts nothing. */
  private readonly ids = computed(() =>
    !this.active()
      ? ''
      : this.character() ||
        this.members()
          .map((m) => m.characterId)
          .sort()
          .join(' '),
  );

  /** undefined until every character has answered once. */
  protected readonly shown = signal<MergedLogs | undefined>(undefined);
  protected readonly loading = signal(false);
  private readonly failed = signal<readonly string[]>([]);
  protected readonly unreadable = computed(() =>
    this.members()
      .filter((m) => this.failed().includes(m.characterId))
      .map((m) => this.nameOf(m)),
  );
  private readonly names = signal<Record<string, string>>({});
  private readonly format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  constructor() {
    let stops: (() => void)[] = [];
    const stop = () => {
      for (const s of stops) s();
      stops = [];
    };
    effect(() => {
      const ids = this.ids().split(' ').filter(Boolean);
      const [rollsOnly, max] = [this.rollsOnly(), this.max()];
      this.attempt();
      untracked(() => {
        stop();
        this.failed.set([]);
        if (!ids.length) return;
        this.loading.set(true);
        const lists = new Map<string, WithId<LogEntry>[]>();
        // Shown only once everyone has answered, so a slow Journal can't leave a gap.
        const answered = (id: string, list: WithId<LogEntry>[]) => {
          lists.set(id, list);
          if (lists.size < ids.length) return;
          this.shown.set(mergeLogs([...lists.values()], max));
          this.loading.set(false);
        };
        stops = ids.map((id) =>
          this.log.watch(
            id,
            { rollsOnly, max: max + 1 },
            (list) => answered(id, list),
            (error) => {
              console.error(`Loading the Journal of character ${id} failed`, error);
              this.failed.update((all) => [...all, id]);
              answered(id, []);
            },
          ),
        );
      });
    });
    effect(() => {
      if (!this.active()) return;
      const missing = this.members().filter((m) => !(m.characterId in untracked(this.names)));
      for (const { characterId } of missing) void this.loadName(characterId);
    });
    inject(DestroyRef).onDestroy(stop);
  }

  private async loadName(id: string): Promise<void> {
    try {
      const name = (await this.characters.get(id))?.name;
      if (name) this.names.update((all) => ({ ...all, [id]: name }));
    } catch {
      // The player's name stands in for it.
    }
  }

  /** "Vivec (Bob)", or only the player until the character's name has loaded. */
  protected nameOf(m: CampaignMember): string {
    const name = this.names()[m.characterId];
    return name ? `${name} (${m.playerName})` : m.playerName;
  }

  protected date(date: Date | null): string {
    return date ? this.format.format(date) : 'now';
  }

  private restart(): void {
    this.shown.set(undefined);
    this.max.set(JOURNAL_PAGE);
    // Also when the same characters are read again (a party of one).
    this.retry();
  }

  protected pickCharacter(id: string): void {
    this.restart();
    this.picked.set(id);
  }

  protected only(rolls: boolean): void {
    if (rolls === this.rollsOnly()) return;
    this.restart();
    this.rollsOnly.set(rolls);
  }

  protected older(): void {
    this.max.update((n) => n + JOURNAL_PAGE);
  }

  protected retry(): void {
    this.attempt.update((n) => n + 1);
  }
}
