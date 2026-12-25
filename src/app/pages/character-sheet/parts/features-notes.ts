import { Component, computed, inject } from '@angular/core';
import { featureColor } from '../../../shared/class-color';
import { FeatureView } from '../logic/derive';
import { quickFeatures } from '../logic/action-tabs';
import { FeatureTabId, featureTabOf, featureTabs } from '../logic/feature-tabs';
import { SheetStore } from '../sheet-store';
import { DcTip } from './dc-tip';
import { ExertionRow } from './exertion-row';
import { FeatureRow } from './feature-row';
import { LaterDamage } from './later-damage';
import { ShoutsList } from './shouts-list';
import { panelId, tabId, TabList } from './tab-list';
import { rememberedSelection, tabMemoryKey } from './tab-memory';

/**
 * Every feature, as sub-tabs: Powers, Toggles and Reactions with their buttons, then the
 * features and traits that are always on, and the shouts. Empty ones are left out; the last
 * one is remembered per character in this browser.
 */
@Component({
  selector: 'app-features-tab',
  imports: [DcTip, ExertionRow, FeatureRow, LaterDamage, ShoutsList, TabList],
  template: `
    <app-tab-list
      prefix="features"
      label="Kinds of features"
      [tabs]="tabs()"
      [(selected)]="selected"
    />
    @for (tab of tabs(); track tab.id) {
      <div
        class="tab-panel"
        role="tabpanel"
        tabindex="0"
        [id]="panelIdOf(tab.id)"
        [attr.aria-labelledby]="tabIdOf(tab.id)"
        [hidden]="selected() !== tab.id"
      >
        @if (tab.id === 'shouts') {
          <app-shouts-list />
        } @else {
          <ul class="list">
            @if (tab.id === 'reactions' && block(); as b) {
              <li class="entry"><app-exertion-row [exertion]="b" /></li>
            }
            @for (f of featuresOf(tab.id); track f.key) {
              <li class="entry" [class]="color(f)">
                @if (tab.id !== 'traits') {
                  <app-feature-row [feature]="f" />
                  <p class="muted">{{ sourceText(f) }}</p>
                } @else {
                  <div class="row">
                    <span class="name" [class]="color(f)">{{ f.name }}</span>
                    <span class="muted">{{ sourceText(f) }}</span>
                  </div>
                  <p class="text">{{ f.text }}</p>
                  @for (pick of f.picks ?? []; track $index) {
                    <p class="pick">Your pick: {{ pick }}</p>
                  }
                  @for (dc of f.dcs; track dc.label) {
                    <p class="muted"><app-dc-tip [dc]="dc" /></p>
                  }
                  <app-later-damage [damage]="f.laterDamage" />
                  @if (f.kind === 'inPlay' && f.reason) {
                    <p class="muted">At the table: {{ f.reason }}</p>
                  }
                }
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .tab-panel {
      margin-top: $space-3;
      &[hidden] {
        display: none;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .list {
      @include plain-list;
    }
    .entry {
      padding: $space-2 0;
    }
    .entry + .entry {
      border-top: 1px solid $color-brass-dark;
    }
    // Class features: a bar in their colour.
    .entry[class*='class-'] {
      padding-left: $space-2;
      border-left: $class-bar solid;
      @include class-color(border-left-color);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .name {
      flex: 1;
      color: $color-heading;
      @include class-color;
    }
    .muted {
      @include muted-small;
      margin: $space-1 0 0;
    }
    .row .muted {
      margin: 0;
    }
    .text {
      margin: $space-1 0 0;
      white-space: pre-line;
    }
    .pick {
      margin: $space-1 0 0;
      color: $color-heading;
    }
  `,
})
export class FeaturesTab {
  protected readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);

  /** The Block reaction: with a usable shield (a bound one too), or the Rogue's Parry. */
  protected readonly block = computed(() => this.view().exertions.find((e) => e.id === 'block'));
  protected readonly tabs = computed(() =>
    featureTabs(this.view().features, this.view().shouts.length, !!this.block()),
  );
  protected readonly selected = rememberedSelection(
    tabMemoryKey(this.store.character()?.id ?? '', 'features'),
    this.tabs,
  );

  protected featuresOf(tab: FeatureTabId): FeatureView[] {
    return this.view().features.filter((f) => featureTabOf(f) === tab);
  }

  protected color(f: FeatureView): string {
    return featureColor(f, this.view().cls.id);
  }

  protected sourceText(f: FeatureView): string {
    return f.source + (f.level ? ' · level ' + f.level : '');
  }

  protected tabIdOf(id: string): string {
    return tabId('features', id);
  }
  protected panelIdOf(id: string): string {
    return panelId('features', id);
  }
}

/**
 * The powers and toggles used most in a fight (bonus actions, reactions, anything with
 * uses or a cost): the Actions block's Powers tab, shown only when there is something here.
 */
@Component({
  selector: 'app-powers-panel',
  imports: [FeatureRow],
  template: `
    <ul class="list">
      @for (f of quick(); track f.key) {
        <li class="entry"><app-feature-row [feature]="f" [compact]="true" /></li>
      }
    </ul>
    <p class="muted">Every feature, with its text, is in the Features tab.</p>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .entry {
      padding: $space-2 0;
    }
    .entry + .entry {
      border-top: 1px solid $color-brass-dark;
    }
    .muted {
      @include muted-small;
      margin: $space-1 0 0;
    }
  `,
})
export class PowersPanel {
  protected readonly store = inject(SheetStore);
  protected readonly quick = computed(() => quickFeatures(this.store.view()?.features ?? []));
}

/** Free-text notes, saved with the rest of the sheet (not logged). */
@Component({
  selector: 'app-notes-tab',
  template: `
    <label for="sheet-notes" class="label">Notes</label>
    <textarea
      id="sheet-notes"
      rows="12"
      maxlength="10000"
      [readOnly]="store.readOnly()"
      [value]="notes()"
      (input)="onInput($event)"
    ></textarea>
    @if (!store.readOnly()) {
      <p class="hint">{{ notes().length }} / 10000</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .label {
      display: block;
      margin-bottom: $space-1;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      resize: vertical;
    }
    .hint {
      @include muted-small;
      margin: $space-1 0 0;
      text-align: right;
    }
  `,
})
export class NotesTab {
  protected readonly store = inject(SheetStore);
  protected readonly notes = computed(() => this.store.state()?.notes ?? '');

  protected onInput(event: Event): void {
    this.store.setNotes((event.target as HTMLTextAreaElement).value);
  }
}
