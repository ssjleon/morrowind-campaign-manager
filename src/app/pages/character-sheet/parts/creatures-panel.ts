import { Component, computed, inject, signal } from '@angular/core';
import { BestiaryColor } from '../../../campaigns/bestiary';
import { StatBlockView } from '../../../encounters/stat-block';
import { StatBlockDialogService } from '../../../encounters/stat-block-dialog';
import { bestiaryColorClass } from '../../../shared/bestiary-color';
import { CreatureActions } from '../creature-actions';
import { overLimitText } from '../logic/creature-results';
import { CREATURE_LABEL } from '../../../rules/creatures';
import { CreatureView } from '../../../campaigns/creatures';
import { SheetStore } from '../sheet-store';
import { CreatureDialogService } from './creature-dialog';
import { CreatureHealth } from './creature-health';

/**
 * Creatures: the character's summons, companions and controlled creatures (Bestiary, "Summoned
 * creatures"; Classes, Green Pact Taming), each with its Health, Damage / Heal, its stat block and
 * Dismiss, Release or End control; for a Beastmaster also "Tame a beast". Durations are text,
 * nothing is counted.
 */
@Component({
  selector: 'app-creatures-panel',
  imports: [CreatureHealth, StatBlockView],
  template: `
    @if (overLimit(); as text) {
      <p class="warn" role="status">{{ text }}</p>
    }
    @if (actions.creatures().length) {
      <ul class="list" aria-label="Your creatures">
        @for (c of actions.creatures(); track c.effect.id) {
          <li>
            <h3 [class]="'creature-name ' + color(c.effect.color)">{{ c.name }}</h3>
            <p class="note">
              {{ label[c.effect.kind] }} · {{ c.effect.source
              }}{{ c.effect.duration ? ' · lasts ' + c.effect.duration : '' }}
            </p>
            @if (c.stats; as s) {
              <app-creature-health [creature]="c" idPrefix="tab-creature" />
              @if (store.readOnly()) {
                <details>
                  <summary>Stat block</summary>
                  <app-stat-block [block]="s.block" [headingId]="'creature-' + c.effect.id" />
                </details>
              }
            }
            @if (!store.readOnly()) {
              <div class="buttons">
                @if (c.stats) {
                  <button
                    type="button"
                    class="small"
                    aria-haspopup="dialog"
                    (click)="dialogs.open(c.effect.id)"
                  >
                    Stat block and rolls<span class="visually-hidden"> of {{ c.name }}</span>
                  </button>
                }
                @if (c.stats && actions.canAddToOrder(c.effect.id)) {
                  <button
                    type="button"
                    class="small"
                    (click)="actions.addToOrder(c.effect.id)"
                  >
                    Add to initiative<span class="visually-hidden">: {{ c.name }}</span>
                  </button>
                }
                <button type="button" class="small" (click)="actions.end(c.effect.id)">
                  {{ end[c.effect.kind] }}<span class="visually-hidden"> {{ endOf(c) }}</span>
                </button>
              </div>
            }
          </li>
        }
      </ul>
    } @else {
      <p class="note">No creature is with you.</p>
    }
    @if (actions.bestiaryState() === 'loading') {
      <p class="note" role="status">Loading the Bestiary…</p>
    } @else if (actions.bestiaryState() === 'error') {
      <p class="field-error" role="alert">
        Couldn't load the Bestiary, so stat blocks are missing.
        <button type="button" class="small" (click)="actions.load()">Retry</button>
      </p>
    }
    @if (canTame() && !store.readOnly()) {
      <details class="tame" (toggle)="$any($event.target).open && actions.load()">
        <summary>Tame a beast…</summary>
        <p class="note">
          A beast up to level {{ store.view()!.creatureOwner.level }}. Make the attempt at the table
          first (the save DC is in Features, Green Pact Taming), then add it here.
        </p>
        @if (actions.beasts().length) {
          <label class="pick" for="tame-beast">Beast</label>
          <select id="tame-beast" (change)="picked.set($any($event.target).value)">
            @for (b of actions.beasts(); track b.key) {
              <option [value]="b.key" [selected]="b.key === beast()?.key">
                {{ b.name }} (level {{ b.level }})
              </option>
            }
          </select>
          <div class="buttons">
            <button type="button" class="small" aria-haspopup="dialog" (click)="look()">
              Stat block<span class="visually-hidden"> of {{ beast()?.name }}</span>
            </button>
            <button type="button" class="small" (click)="tame()">
              Tame<span class="visually-hidden"> {{ beast()?.name }}</span>
            </button>
          </div>
        }
      </details>
    }
    @if (actions.problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    li + li {
      margin-top: $space-3;
      padding-top: $space-3;
      border-top: 1px solid $color-brass-dark;
    }
    h3 {
      margin: 0;
      font-size: $font-size-base;
      overflow-wrap: anywhere;
    }
    .creature-name {
      @include bestiary-color;
    }
    .note {
      @include muted-small;
      margin: 0 0 $space-2;
    }
    .warn {
      margin: 0 0 $space-2;
      color: $color-error-text;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin-top: $space-2;
    }
    .small {
      @include small-button;
    }
    summary {
      cursor: pointer;
      min-height: $touch-target-compact;
    }
    .tame {
      margin-top: $space-3;
    }
    .pick {
      display: block;
      font-size: $font-size-small;
    }
    select {
      max-width: 100%;
    }
  `,
})
export class CreaturesPanel {
  protected readonly store = inject(SheetStore);
  protected readonly actions = inject(CreatureActions);
  protected readonly dialogs = inject(CreatureDialogService);
  private readonly blocks = inject(StatBlockDialogService);

  protected readonly label = CREATURE_LABEL;
  protected readonly end = {
    summon: 'Dismiss',
    companion: 'Release',
    controlled: 'End control',
  };

  protected readonly picked = signal<string | null>(null);
  protected readonly canTame = computed(() => !!this.store.view()?.creatureOwner.limits.companion);
  protected readonly beast = computed(() => {
    const list = this.actions.beasts();
    return list.find((b) => b.key === this.picked()) ?? list[0] ?? null;
  });
  protected readonly overLimit = computed(() => {
    const [state, view] = [this.store.state(), this.store.view()];
    return state && view ? overLimitText(state, view) : null;
  });

  protected endOf(c: CreatureView): string {
    return c.effect.kind === 'controlled' ? `of ${c.name}` : c.name;
  }

  protected color(key: string | null): string {
    return bestiaryColorClass(key as BestiaryColor | null);
  }

  protected look(): void {
    const beast = this.beast();
    const block = beast && this.actions.blockOf(beast);
    if (block) this.blocks.open(block);
  }

  protected tame(): void {
    const beast = this.beast();
    if (beast) void this.actions.tame(beast);
  }
}
