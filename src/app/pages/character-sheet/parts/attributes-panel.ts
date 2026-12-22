import { Component, computed, inject, signal } from '@angular/core';
import { AttributeId, RollPart } from '../../../models';
import { attributeTips } from '../../../rules/attribute-tips';
import { formatBonus, sumParts } from '../../../rules/roll-parts';
import { fortifyText } from '../logic/fortify-text';
import { attributeIcon } from '../../../shared/art/art';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { Panel } from '../../../shared/panel/panel';
import { damageAttribute, restoreAttribute } from '../logic/actions';
import { AttributeView } from '../logic/derive';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { AmountAction, AmountControl } from './amount-control';
import { RollButton } from './roll-button';
import { SavesList } from './saves-skills';
import { TabBlock } from './tab-block';
import { TabDef } from './tab-list';
import { tabMemoryKey } from './tab-memory';

const TABS: TabDef[] = [
  { id: 'core', label: 'Core Attributes' },
  { id: 'saves', label: 'Saving Throws' },
];

/**
 * The eight attributes and the saving throws, as two tabs. Core Attributes: current score,
 * the modifier, the check as a roll button, and an "Adjust" section per attribute for
 * Damage, Restore and Fortify. The last tab chosen is remembered per character.
 */
@Component({
  selector: 'app-attributes-panel',
  imports: [Panel, RollButton, AmountControl, SavesList, TabBlock, InfoTip],
  template: `
    <app-panel heading="Attributes" collapseKey="attributes">
      <app-tab-block
        #block
        prefix="attributes"
        label="Attributes and saving throws"
        [tabs]="tabs"
        [memoryKey]="memoryKey()"
      >
        @if (block.selected() === 'saves') {
          <app-saves-list />
        } @else {
          <div class="row head" aria-hidden="true">
            <span></span><span>Score</span><span>Mod</span><span>Check</span><span></span>
          </div>
          <ul class="list">
            @for (a of view().attributes; track a.id) {
              <li class="attribute">
                <div class="row">
                  <span class="name">
                    <img [src]="attributeIcon(a.id)" alt="" width="24" height="24" />
                    <app-info-tip
                      [label]="a.name"
                      [text]="tips()[a.id].text"
                      [extra]="tips()[a.id].extra"
                    />
                  </span>
                  <span class="score">{{ a.current }}</span>
                  <span class="mod">
                    <span class="visually-hidden">modifier</span>
                    {{ signed(a.mod) }}
                  </span>
                  <app-roll-button
                    [text]="bonus(a.check)"
                    [label]="a.name + ' check'"
                    [blocked]="view().actProblem"
                    [run]="checkRoll(a)"
                  />
                  @if (!store.readOnly()) {
                    <button
                      type="button"
                      class="adjust"
                      [attr.aria-expanded]="open() === a.id"
                      [attr.aria-controls]="'adjust-' + a.id"
                      (click)="toggle(a.id)"
                    >
                      Adjust<span class="visually-hidden"> {{ a.name }}</span>
                    </button>
                  }
                </div>
                @if (a.damage || a.fortify || a.items.length) {
                  <p class="changes">
                    <span>normal {{ a.normal }}</span>
                    @if (a.damage) {
                      <span>−{{ a.damage }} damage</span>
                    }
                    @for (text of fortifyTexts(a); track $index) {
                      <span>{{ text }}</span>
                    }
                  </p>
                }
                @if (open() === a.id && !store.readOnly()) {
                  <div class="controls" [id]="'adjust-' + a.id">
                    <app-amount-control [label]="a.name" [actions]="actions(a.id)" />
                    <button type="button" class="small" (click)="ui.openFortify(a.id)">
                      Fortify<span class="visually-hidden"> {{ a.name }}</span>
                    </button>
                  </div>
                }
              </li>
            }
          </ul>
          @if (view().fatigueMod) {
            <p class="hint">
              Checks and saves include your fatigue band ({{ view().fatigueBand }}
              {{ signed(view().fatigueMod!) }}).
            </p>
          }
        }
      </app-tab-block>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .attribute + .attribute {
      border-top: 1px solid $color-brass-dark;
    }
    .row {
      display: grid;
      // Tight on purpose: "Intelligence" with its icon must fit a 1200px or 360px screen.
      grid-template-columns: minmax(0, 1fr) 2rem 2.25rem 3.25rem 4rem;
      align-items: center;
      gap: $space-1;
      padding: $space-1 0;
    }
    .name {
      display: flex;
      align-items: center;
      gap: $space-1;
      img {
        flex: none;
      }
    }
    .head {
      @include muted-small;
      padding: 0;
      text-align: center;
    }
    .mod {
      color: $color-text-muted;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      @include muted-small;
      margin: $space-2 0 0;
    }
    .score {
      font-family: $font-heading;
      font-size: 1.25rem;
      color: $color-heading;
      text-align: right;
    }
    .changes {
      @include muted-small;
    }
    .changes {
      display: flex;
      flex-wrap: wrap;
      column-gap: $space-3;
      margin: 0 0 $space-1;
    }
    .adjust,
    .small {
      @include small-button;
    }
    .adjust {
      padding: 0 $space-1;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-start;
      padding: $space-2 0;
    }
  `,
})
export class AttributesPanel {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly ui = inject(SheetUi);
  protected readonly view = computed(() => this.store.view()!);
  /** What each attribute does, shown on its name. */
  protected readonly tips = computed(() => attributeTips(this.store.data()!.skills));
  protected readonly open = signal<AttributeId | null>(null);
  protected readonly tabs = TABS;
  protected readonly attributeIcon = attributeIcon;
  protected readonly memoryKey = computed(() =>
    tabMemoryKey(this.store.character()!.id, 'attributes'),
  );

  protected bonus(parts: RollPart[]): string {
    return formatBonus(sumParts(parts));
  }

  protected readonly signed = formatBonus;
  protected readonly fortifyTexts = fortifyText;

  protected toggle(id: AttributeId): void {
    this.open.update((current) => (current === id ? null : id));
  }

  protected checkRoll(a: AttributeView) {
    return () =>
      this.roller.askD20({
        title: `${a.name} check`,
        parts: a.check,
        modes: a.checkModes,
        followUpKind: { kind: 'check', attribute: a.id },
        note: [...this.store.view()!.checkNotes, ...a.checkNotes].join('. ') || null,
      });
  }

  protected actions(id: AttributeId): AmountAction[] {
    return [
      {
        label: 'Damage',
        run: (amount) =>
          this.store.apply(damageAttribute(this.store.state()!, this.view(), id, amount)),
      },
      {
        label: 'Restore',
        run: (amount) =>
          this.store.apply(restoreAttribute(this.store.state()!, this.view(), id, amount)),
      },
    ];
  }
}
