import { Component, computed, input } from '@angular/core';
import { CharacterSummary as Summary } from '../../models';
import { portraitAlt, racePortrait } from '../art/art';
import { classColor } from '../class-color';

/**
 * One character in a list (the DM's requests and party, the join page): race portrait,
 * name, race, class in its colour and level, plus the player's name and a note.
 * `names` maps race and class ids to their names (from races.json and classes.json).
 */
@Component({
  selector: 'app-character-summary',
  template: `
    @let c = character();
    <img class="portrait" [src]="portrait()" [alt]="alt()" width="56" height="56" loading="lazy" />
    <div class="text">
      <span class="name">{{ c.name }}</span>
      <span class="meta"
        >Level {{ c.level }} {{ race() }}
        <span class="class-name" [class]="color()">{{ className() }}</span></span
      >
      @if (playerName()) {
        <span class="meta">Player: {{ playerName() }}</span>
      }
      @if (note()) {
        <span class="note">{{ note() }}</span>
      }
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    :host {
      display: flex;
      align-items: center;
      gap: $space-3;
      min-width: 0;
    }
    .portrait {
      flex: none;
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .name {
      font-family: $font-heading;
      color: $color-heading;
      overflow-wrap: anywhere;
    }
    .meta,
    .note {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .note {
      font-style: italic;
    }
    .class-name {
      @include class-color;
    }
  `,
})
export class CharacterSummaryView {
  readonly character = input.required<Summary>();
  readonly names = input<Map<string, string> | null>(null);
  readonly playerName = input<string | null>(null);
  readonly note = input<string | null>(null);

  protected readonly race = computed(() => this.names()?.get(this.character().raceId) ?? '');
  protected readonly className = computed(() => this.names()?.get(this.character().classId) ?? '');
  protected readonly color = computed(() => classColor(this.character().classId));
  protected readonly portrait = computed(() =>
    racePortrait(this.character().raceId, this.character().sex),
  );
  protected readonly alt = computed(() =>
    portraitAlt(this.race() || 'Character', this.character().sex),
  );
}
