import { Component, inject } from '@angular/core';
import { EncounterStore } from './encounter-store';

const TIME = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

/**
 * The DM's recent enemy rolls in this encounter (the last 30, newest first), kept in the
 * DM-only encounterDm document: players never see them. Cleared when the encounter ends.
 */
@Component({
  selector: 'app-recent-rolls',
  template: `
    @if (store.rollError(); as e) {
      <p class="error" role="alert">{{ e }}</p>
    }
    @if (store.rolls().length) {
      <ol class="rolls">
        @for (r of store.rolls(); track r.at + r.title) {
          <li>
            <span class="title">{{ r.title }}</span>
            <span class="text">{{ r.text }}</span>
            <span class="time">{{ time(r.at) }}</span>
          </li>
        }
      </ol>
    } @else {
      <p class="muted">
        No rolls yet. Open an enemy's stat block (its name in the order) and roll its attacks,
        spells, checks and saves. Only you see them.
      </p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;

    :host {
      display: block;
    }
    .rolls {
      @include plain-list;
      max-height: 18rem;
      position: relative;
      overflow-y: auto;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 $space-2;
      padding: $space-1 0;
      border-bottom: 1px solid $color-brass-dark;
    }
    .title {
      color: $color-heading;
      overflow-wrap: anywhere;
    }
    .text {
      grid-column: 1 / -1;
      font-size: $font-size-small;
      overflow-wrap: anywhere;
    }
    .time,
    .muted {
      @include muted-small;
    }
    .error {
      color: $color-error-text;
    }
  `,
})
export class RecentRolls {
  protected readonly store = inject(EncounterStore);

  protected time(at: number): string {
    return TIME.format(new Date(at));
  }
}
