import { Component, computed, inject } from '@angular/core';
import { creatureEffects } from '../../../rules/creatures';
import { regenEffects } from '../../../rules/fatigue';
import { fortifyEffects } from '../../../rules/resources';
import { forgetCollapsed } from '../../../shared/panel/collapse-memory';
import { Panel } from '../../../shared/panel/panel';
import { actionTabs } from '../logic/action-tabs';
import { SheetStore } from '../sheet-store';
import { AfflictionsPanel } from './afflictions-panel';
import { AttacksPanel, EffectsPanel } from './effects-attacks';
import { CreaturesPanel } from './creatures-panel';
import { ExertionsPanel } from './exertions-panel';
import { PowersPanel } from './features-notes';
import { panelId, tabId, TabList } from './tab-list';
import { ShoutsList } from './shouts-list';
import { rememberedSelection, tabMemoryKey } from './tab-memory';

/** The blocks that became tabs here had their own fold keys; nothing reads them any more. */
const OLD_COLLAPSE_KEYS = ['powers', 'attacks', 'exertions', 'fortify', 'afflictions'];

/**
 * Actions: Powers, Shouts (Tongue and Graybeard), Attacks, Creatures (summons and
 * companions), Exertions, Fortify & toggles and
 * Effects & Afflictions as tabs in one block that folds as a whole. Every tab stays mounted (hidden when not selected), so what
 * was typed in one survives switching. The last tab is remembered per character in this browser.
 * Tabs with something on or left show a small count.
 */
@Component({
  selector: 'app-actions-block',
  imports: [
    Panel,
    TabList,
    PowersPanel,
    ShoutsList,
    AttacksPanel,
    CreaturesPanel,
    ExertionsPanel,
    EffectsPanel,
    AfflictionsPanel,
  ],
  template: `
    <app-panel heading="Actions" collapseKey="actions">
      <app-tab-list prefix="actions" label="Actions" [tabs]="tabs()" [(selected)]="selected" />
      @for (tab of tabs(); track tab.id) {
        <div
          class="tab-panel"
          role="tabpanel"
          tabindex="0"
          [id]="panelIdOf(tab.id)"
          [attr.aria-labelledby]="tabIdOf(tab.id)"
          [hidden]="selected() !== tab.id"
        >
          @switch (tab.id) {
            @case ('powers') {
              <app-powers-panel />
            }
            @case ('shouts') {
              <app-shouts-list [compact]="true" />
            }
            @case ('attacks') {
              <app-attacks-panel />
            }
            @case ('creatures') {
              <app-creatures-panel />
            }
            @case ('exertions') {
              <app-exertions-panel />
            }
            @case ('fortify') {
              <app-effects-panel />
            }
            @case ('afflictions') {
              <app-afflictions-panel />
            }
          }
        </div>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    :host {
      display: block;
    }
    .tab-panel {
      margin-top: $space-3;
      &[hidden] {
        display: none;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
  `,
})
export class ActionsBlock {
  protected readonly store = inject(SheetStore);

  protected readonly tabs = computed(() => {
    const view = this.store.view();
    const state = this.store.state();
    return actionTabs({
      features: view?.features ?? [],
      shoutCount: view?.shouts.length ?? 0,
      creatureCount: creatureEffects(state?.effects ?? []).length,
      canTame: !!view?.creatureOwner.limits.companion,
      effectCount:
        fortifyEffects(state?.effects ?? []).length +
        regenEffects(state?.effects ?? []).length +
        (view?.bound.length ?? 0),
      conditionCount: view?.conditions.length ?? 0,
      diseaseCount: view?.diseases.length ?? 0,
      defenseCount: state?.addedDefenses.length ?? 0,
      wornCount: view?.wornEnchantments.length ?? 0,
    });
  });
  /** The remembered tab at first; the first one when it goes away (levelling down). */
  protected readonly selected = rememberedSelection(
    tabMemoryKey(this.store.character()?.id ?? '', 'actions'),
    this.tabs,
  );

  constructor() {
    forgetCollapsed(OLD_COLLAPSE_KEYS);
  }

  protected tabIdOf(id: string): string {
    return tabId('actions', id);
  }
  protected panelIdOf(id: string): string {
    return panelId('actions', id);
  }
}
