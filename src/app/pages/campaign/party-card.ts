import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DEATH_SAVES_NEEDED } from '../../rules/death-saves';
import { portraitAlt, racePortrait, resourceIcon } from '../../shared/art/art';
import { classColor } from '../../shared/class-color';
import { ResourceBar } from '../../shared/resource-bar/resource-bar';
import { BadgeStrip } from '../character-sheet/parts/badge-strip';
import { DOWN_LABEL, PartyCardModel } from './party-card-model';

const POOL_LABEL = { health: 'Health', magicka: 'Magicka', fatigue: 'Fatigue' } as const;

/**
 * One party member on the DM's campaign page, live: who they are, Health / Magicka / Fatigue,
 * AC and the passive scores, and their conditions. At 0 Health the death saves and Stable /
 * Dead come first, so it is obvious who is down. The name is a link that covers the whole
 * card and opens the read-only sheet; the page puts its Remove button beside it.
 */
@Component({
  selector: 'app-party-card',
  imports: [BadgeStrip, ResourceBar, RouterLink],
  template: `
    @let c = card();
    <article
      class="card"
      [class.down]="!!c.down"
      [attr.aria-labelledby]="'party-name-' + c.characterId"
    >
      <header class="who">
        <img
          class="portrait"
          [src]="racePortrait(c.raceId, c.sex)"
          [alt]="portraitAlt(c.raceName, c.sex)"
          width="64"
          height="64"
          loading="lazy"
        />
        <div class="text">
          <h3 class="name" [id]="'party-name-' + c.characterId">
            <a class="open" [routerLink]="['/campaigns', campaignId(), 'party', c.characterId]"
              >{{ c.name }}<span class="visually-hidden">: open the sheet (read-only)</span></a
            >
          </h3>
          <p class="meta">
            Level {{ c.level }} {{ c.raceName }}
            <span class="class-name" [class]="classColor(c.classId)"
              >{{ c.className }}{{ c.subclassName ? ' (' + c.subclassName + ')' : '' }}</span
            >
          </p>
          <p class="meta">Played by {{ c.playerName }}</p>
        </div>
      </header>

      @if (c.note) {
        <p class="meta">{{ c.note }}</p>
      }
      @if (c.down; as d) {
        <section class="death" [attr.aria-label]="c.name + ' is down'">
          <p class="status" [class]="d.status">
            {{ downLabel[d.status] }}<span class="visually-hidden">: 0 Health</span>
          </p>
          <dl class="saves">
            <div>
              <dt>Successes</dt>
              <dd [attr.aria-label]="d.successes + ' of ' + needed">
                @for (n of boxes; track n) {
                  <span class="pip" [class.on]="d.successes >= n" aria-hidden="true"></span>
                }
              </dd>
            </div>
            <div>
              <dt>Failures</dt>
              <dd [attr.aria-label]="d.failures + ' of ' + needed">
                @for (n of boxes; track n) {
                  <span class="pip fail" [class.on]="d.failures >= n" aria-hidden="true"></span>
                }
              </dd>
            </div>
          </dl>
          @if (d.massive) {
            <p class="massive">Massive damage: the DM decides.</p>
          }
        </section>
      }

      <ul class="pools" aria-label="Resources">
        @for (p of c.pools; track p.pool) {
          <li>
            <img [src]="resourceIcon(p.pool)" alt="" width="24" height="24" />
            <span class="pool-name">{{ label[p.pool] }}</span>
            <app-resource-bar [kind]="p.pool" [current]="p.current" [max]="p.max" />
            @if (p.pool === 'health' && c.tempHealth) {
              <span class="temp">+{{ c.tempHealth }} temporary</span>
            }
          </li>
        }
      </ul>

      <dl class="scores">
        <div>
          <dt>AC</dt>
          <dd>{{ c.ac }}</dd>
        </div>
        @for (p of c.passives; track p.name) {
          <div>
            <dt>{{ p.name }}</dt>
            <dd>{{ p.total }}</dd>
          </div>
        }
      </dl>

      <app-badge-strip [badges]="c.badges" [label]="c.name + ': effects and afflictions'" />
    </article>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    :host {
      display: block;
      min-width: 0;
    }
    .card {
      position: relative;
      display: grid;
      gap: $space-2;
      height: 100%;
      box-sizing: border-box;
      padding: $space-3;
      border: 1px solid $color-brass-dark;
      background: $color-panel-raised;
      &:hover,
      &:focus-within {
        border-color: $color-brass;
      }
      &.down {
        border: 2px solid $color-error-border;
      }
    }
    .who {
      display: flex;
      gap: $space-3;
      align-items: center;
      min-width: 0;
    }
    .portrait {
      flex: none;
    }
    .text {
      min-width: 0;
    }
    .name {
      margin: 0;
      font-size: 1.25rem;
      overflow-wrap: anywhere;
    }
    // The link covers the whole card (a stretched link), so a click anywhere opens the sheet.
    .open {
      color: $color-heading;
      text-decoration: none;
      &::after {
        content: '';
        position: absolute;
        inset: 0;
      }
      &:hover {
        text-decoration: underline;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .meta {
      margin: 0;
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .class-name {
      @include class-color;
    }
    .death {
      display: grid;
      gap: $space-1;
      padding: $space-2;
      border: 1px solid $color-error-border;
      background: $color-error-bg;
    }
    .status {
      margin: 0;
      font-family: $font-heading;
      font-size: 1.5rem;
      color: $color-error-text;
      &.stable {
        color: $color-success-text;
      }
    }
    .saves {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-4;
      margin: 0;
      div {
        display: flex;
        gap: $space-2;
        align-items: center;
      }
      dd {
        display: flex;
        gap: $space-1;
        margin: 0;
      }
    }
    .pip {
      width: 0.9rem;
      height: 0.9rem;
      border: 1px solid $color-success-text;
      border-radius: 50%;
      &.on {
        background: $color-success-text;
      }
      &.fail {
        border-color: $color-error-text;
        &.on {
          background: $color-error-text;
        }
      }
    }
    .massive {
      margin: 0;
      font-size: $font-size-small;
      color: $color-error-text;
    }
    .pools {
      display: grid;
      gap: $space-1;
      margin: 0;
      padding: 0;
      list-style: none;
      li {
        display: grid;
        grid-template-columns: auto 4.5rem 1fr;
        align-items: center;
        gap: $space-2;
      }
    }
    .down .pools {
      opacity: 0.7;
    }
    .pool-name {
      font-size: $font-size-small;
    }
    .temp {
      grid-column: 3;
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .scores {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-4;
      margin: 0;
      div {
        display: flex;
        gap: $space-1;
        align-items: baseline;
      }
      dt {
        font-size: $font-size-small;
        color: $color-text-muted;
      }
      dd {
        margin: 0;
        font-family: $font-heading;
        color: $color-heading;
      }
    }
  `,
})
export class PartyCard {
  readonly card = input.required<PartyCardModel>();
  readonly campaignId = input.required<string>();

  protected readonly label = POOL_LABEL;
  protected readonly downLabel = DOWN_LABEL;
  protected readonly needed = DEATH_SAVES_NEEDED;
  protected readonly boxes = Array.from({ length: DEATH_SAVES_NEEDED }, (_, i) => i + 1);
  protected readonly racePortrait = racePortrait;
  protected readonly portraitAlt = portraitAlt;
  protected readonly resourceIcon = resourceIcon;
  protected readonly classColor = classColor;
}
