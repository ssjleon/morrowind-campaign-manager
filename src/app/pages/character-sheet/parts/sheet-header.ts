import { Component, computed, inject } from '@angular/core';
import { formatBonus } from '../../../rules/roll-parts';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { DrawerId, DrawerState, drawerToggleId } from '../drawer-state';
import { AcShield } from './ac-shield';
import { RestsControl } from './rests-control';
import { RollButton } from './roll-button';

/**
 * The header bar: who the character is, the hit dice and rests, the defense (AC shield,
 * initiative, Fortify AC), Proficiency and Movement, the Journal and Initiative drawer
 * buttons (with unread badges) and the save status. It wraps: on phones the name takes
 * its own line, then rests and defense, then the stats and the drawer buttons.
 */
@Component({
  selector: 'app-sheet-header',
  imports: [AcShield, RestsControl, RollButton],
  template: `
    @let v = view();
    <header class="bar">
      <div class="identity">
        <div class="name-row">
          <h1>{{ store.character()?.name }}</h1>
          <button
            type="button"
            class="small"
            aria-haspopup="dialog"
            [attr.aria-label]="'Level ' + v.level + ': change level'"
            (click)="ui.openLevel()"
          >
            Level
          </button>
        </div>
        <p class="who">
          {{ v.sexLabel }} {{ v.race.name }} · {{ v.cls.name }}
          @if (v.subclass) {
            ({{ v.subclass.name }})
          }
          · Level {{ v.level }} · {{ v.birthsign.name }}
        </p>
      </div>
      <app-rests-control class="rests" />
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
          <button type="button" class="small" (click)="ui.openFortify('armorClass')">
            Fortify AC
          </button>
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
      </div>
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
      flex: 1 1 16rem;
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
  protected readonly drawers = inject(DrawerState);
  protected readonly toggleId = drawerToggleId;
  /** `hidden` tells the Initiative drawer apart from the Initiative roll for screen readers. */
  protected readonly drawerButtons: { id: DrawerId; label: string; hidden: string }[] = [
    { id: 'log', label: 'Journal', hidden: '' },
    { id: 'initiative', label: 'Initiative', hidden: ' order' },
  ];
  protected readonly view = computed(() => this.store.view()!);
  protected readonly bonus = formatBonus;

  protected readonly initiative = () => {
    const { parts, modes } = this.view().initiative;
    return this.roller.rollInitiative(parts, modes);
  };
}
