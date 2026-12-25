import { RouterLink } from '@angular/router';
import { Component, computed, inject } from '@angular/core';
import { birthsignIcon, portraitAlt, racePortrait } from '../../../shared/art/art';
import { classColor } from '../../../shared/class-color';
import { formatBonus } from '../../../rules/roll-parts';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { CampaignMembership } from '../campaign-membership';
import { CharacterOffers } from '../character-offers';
import { CharacterTrades } from '../character-trades';
import { DrawerId, DrawerState, drawerToggleId } from '../drawer-state';
import { AcShield } from './ac-shield';
import { DiceRoller } from './dice-roller-dialog';
import { DieIcon } from './die-icon';
import { RestsControl } from './rests-control';
import { RollButton } from './roll-button';

/**
 * The header bar: who the character is, the dice roller, the hit dice and rests, the defense (AC shield,
 * initiative, Fortify AC), Proficiency and Movement, the Journal and Initiative drawer
 * buttons (with unread badges) and the save status. It wraps: on phones the name takes
 * its own line, then rests and defense, then the stats and the drawer buttons.
 */
@Component({
  selector: 'app-sheet-header',
  imports: [AcShield, DieIcon, RestsControl, RollButton, RouterLink],
  template: `
    @let v = view();
    <header class="bar">
      <div class="identity">
        @if (store.character()?.sex; as sex) {
          <img
            class="portrait"
            [src]="racePortrait(v.race.id, sex)"
            [alt]="portraitAlt(v.race.name, sex)"
            width="88"
            height="88"
          />
        }
        <div class="who-is">
          <div class="name-row">
            <h1>{{ store.character()?.name }}</h1>
            @if (!readOnly()) {
              <button
                type="button"
                class="small"
                aria-haspopup="dialog"
                [attr.aria-label]="'Level ' + v.level + ': change level'"
                (click)="ui.openLevel()"
              >
                Level
              </button>
              @let m = membership.state();
              <button
                type="button"
                class="small campaign"
                aria-haspopup="dialog"
                [disabled]="m.kind === 'loading'"
                (click)="ui.openCampaign()"
              >
                @switch (m.kind) {
                  @case ('member') {
                    <span class="visually-hidden">Campaign: </span
                    >{{ m.campaign?.name ?? 'Campaign' }}
                    @if (trades.waiting(); as n) {
                      <span class="badge"
                        >{{ n
                        }}<span class="visually-hidden">
                          {{ n === 1 ? 'trade needs' : 'trades need' }} your answer</span
                        ></span
                      >
                    }
                  }
                  @case ('pending') {
                    Request sent: {{ m.request.campaignName }}
                  }
                  @default {
                    Join campaign
                  }
                }
              </button>
            }
          </div>
          <p class="who">
            {{ v.sexLabel }} {{ v.race.name }} ·
            <span class="class-name" [class]="classColor(v.cls.id)"
              >{{ v.cls.name }}
              @if (v.subclass) {
                ({{ v.subclass.name }})
              }
            </span>
            · Level {{ v.level }} ·
            <span class="sign">
              <img [src]="birthsignIcon(v.birthsign.id)" alt="" width="24" height="24" />
              {{ v.birthsign.name }}
            </span>
          </p>
        </div>
      </div>
      @if (!readOnly()) {
        <div class="rests">
          <button
            #diceButton
            type="button"
            class="dice"
            aria-haspopup="dialog"
            aria-label="Roll dice"
            title="Roll dice"
            (click)="dice.open(diceButton)"
          >
            <app-die-icon [sides]="20" />
          </button>
          <app-rests-control />
        </div>
      }
      <section class="defense" aria-label="Defense">
        <app-ac-shield />
        <div class="defense-side">
          <div class="initiative">
            <span class="label">Initiative</span>
            <app-roll-button
              [text]="bonus(v.initiative.bonus)"
              label="Initiative"
              [run]="initiative"
            />
          </div>
          @if (!readOnly()) {
            <button type="button" class="small" (click)="ui.openFortify('armorClass')">
              Fortify AC
            </button>
          }
        </div>
      </section>
      <dl class="stats">
        <div>
          <dt>Proficiency</dt>
          <dd>{{ bonus(v.proficiencyBonus) }}</dd>
        </div>
        <div>
          <dt>Movement</dt>
          <dd>{{ v.movement }} ft</dd>
        </div>
      </dl>
      <div class="session" role="group" aria-label="Session">
        @for (d of drawerButtons; track d.id) {
          <button
            type="button"
            class="small"
            [id]="toggleId(d.id)"
            [attr.aria-controls]="'drawer-' + d.id"
            [attr.aria-expanded]="drawers.open() === d.id"
            (click)="drawers.toggle(d.id)"
          >
            {{ d.label }}<span class="visually-hidden">{{ d.hidden }}</span>
            @if (drawers.unread()[d.id]; as n) {
              <span class="badge">{{ n }}<span class="visually-hidden"> new</span></span>
            }
          </button>
        }
        @if (offers.campaignId(); as campaignId) {
          <a class="small" [routerLink]="['/campaigns', campaignId, 'journal']">Party Journal</a>
          <button
            type="button"
            class="small offers"
            aria-haspopup="dialog"
            (click)="ui.openOffers()"
          >
            Offers<span class="visually-hidden"> from the DM</span>
            @if (offers.pending().length; as n) {
              <span class="badge">{{ n }}<span class="visually-hidden"> waiting</span></span>
            }
          </button>
        }
      </div>
      @if (!readOnly()) {
        <p class="save" role="status">
          @switch (store.saveState()) {
            @case ('saving') {
              Saving…
            }
            @case ('saved') {
              <span class="saved">Saved</span>
            }
            @case ('error') {
              <span class="error">Couldn't save, retrying</span>
              @if (store.saveError(); as reason) {
                <span class="error-detail">{{ reason }}</span>
              }
            }
          }
        </p>
      }
    </header>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .bar {
      @include bevel-border;
      @include panel-surface;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2 $space-6;
      padding: $space-3 $space-4;
    }
    .identity {
      display: flex;
      flex: 1 1 22rem;
      align-items: center;
      gap: $space-3;
      min-width: 0;
    }
    .portrait {
      flex: none;
      @media (max-width: $breakpoint-phone) {
        width: 4rem;
        height: 4rem;
      }
    }
    .who-is {
      min-width: 0;
    }
    .class-name {
      @include class-color;
    }
    .sign {
      display: inline-flex;
      gap: $space-1;
      align-items: center;
      white-space: nowrap;
      vertical-align: bottom;
    }
    .name-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-1 $space-3;
    }
    h1 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .who {
      margin: 0;
      color: $color-text-muted;
    }
    .defense {
      display: flex;
      align-items: center;
      gap: $space-3;
    }
    .defense-side {
      display: grid;
      gap: $space-1;
      justify-items: start;
    }
    .initiative {
      display: flex;
      gap: $space-2;
      align-items: center;
    }
    .label {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .small {
      @include small-button;
    }
    // A long campaign name wraps instead of widening the header.
    .campaign {
      gap: $space-2;
      max-width: 100%;
      overflow-wrap: anywhere;
      text-align: left;
    }
    // The dice roller stays left of the hit dice on every width.
    .rests {
      display: flex;
      align-items: center;
      gap: $space-3;
      min-width: 0;
    }
    app-rests-control {
      min-width: 0;
    }
    .dice {
      @include button;
      flex: none;
      display: inline-grid;
      place-items: center;
      width: 3.25rem;
      height: 3.25rem;
      padding: 0;
      border-radius: 50%;
    }
    .session {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      .small {
        gap: $space-2;
      }
    }
    .badge {
      min-width: 1.25rem;
      padding: 0 $space-1;
      border-radius: 999px;
      background: $color-brass;
      color: $color-page;
      text-align: center;
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2 $space-6;
      margin: 0;
      div {
        text-align: center;
      }
    }
    dt {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    dd {
      margin: 0;
      font-family: $font-heading;
      font-size: 1.25rem;
      color: $color-heading;
    }
    .save {
      min-width: 9rem;
      margin: 0;
      font-size: $font-size-small;
      text-align: right;
    }
    .saved {
      color: $color-success-text;
    }
    .error {
      color: $color-error-text;
    }
    .error-detail {
      display: block;
      max-width: 22rem;
      margin-left: auto;
      color: $color-error-text;
    }
  `,
})
export class SheetHeader {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly ui = inject(SheetUi);
  protected readonly membership = inject(CampaignMembership);
  /** What the DM offers (nothing on the read-only sheet). */
  protected readonly offers = inject(CharacterOffers);
  /** Trades with the other players; the count is on the campaign button. */
  protected readonly trades = inject(CharacterTrades);
  protected readonly drawers = inject(DrawerState);
  protected readonly dice = inject(DiceRoller);
  protected readonly toggleId = drawerToggleId;
  /** `hidden` tells the Initiative drawer apart from the Initiative roll for screen readers. */
  protected readonly drawerButtons: { id: DrawerId; label: string; hidden: string }[] = [
    { id: 'log', label: 'Journal', hidden: '' },
    { id: 'initiative', label: 'Initiative', hidden: ' order' },
  ];
  protected readonly view = computed(() => this.store.view()!);
  /** The DM's read-only sheet: no Level, campaign, dice, rests, Fortify or save status. */
  protected readonly readOnly = this.store.readOnly;
  protected readonly bonus = formatBonus;
  protected readonly racePortrait = racePortrait;
  protected readonly portraitAlt = portraitAlt;
  protected readonly birthsignIcon = birthsignIcon;
  protected readonly classColor = classColor;

  protected readonly initiative = () => {
    const { parts, modes } = this.view().initiative;
    return this.roller.rollInitiative(parts, modes);
  };
}
