import { Component, computed, effect, inject, linkedSignal } from '@angular/core';
import { fortifyEffects } from '../../../rules/resources';
import { forgetCollapsed } from '../../../shared/panel/collapse-memory';
import { Panel } from '../../../shared/panel/panel';
import { ActionTabId, actionTabs } from '../logic/action-tabs';
import { SheetStore } from '../sheet-store';
import { AfflictionsPanel } from './afflictions-panel';
import { AttacksPanel, EffectsPanel } from './effects-attacks';
import { ExertionsPanel } from './exertions-panel';
import { PowersPanel } from './features-notes';
import { panelId, tabId, TabList } from './tab-list';
import { rememberedTab, storeTab, tabMemoryKey } from './tab-memory';

/** The blocks that became tabs here had their own fold keys; nothing reads them any more. */
const OLD_COLLAPSE_KEYS = ['powers', 'attacks', 'exertions', 'fortify', 'afflictions'];

/**
 * Actions: Powers, Attacks, Exertions, Fortify & toggles and Effects & Afflictions as tabs in
 * one block that folds as a whole. Every tab stays mounted (hidden when not selected), so what
 * was typed in one survives switching. The last tab is remembered per character in this browser.
 * Tabs with something on or left show a small count.
 */
@Component({
  selector: 'app-actions-block',
  imports: [
    Panel,
    TabList,
    PowersPanel,
    AttacksPanel,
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
          [hidden]="shown() !== tab.id"
        >
          @switch (tab.id) {
            @case ('powers') {
              <app-powers-panel />
            }
            @case ('attacks') {
              <app-attacks-panel />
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
  private readonly memoryKey = tabMemoryKey(this.store.character()?.id ?? '', 'actions');

  protected readonly tabs = computed(() => {
    const view = this.store.view();
    const state = this.store.state();
    return actionTabs({
      features: view?.features ?? [],
      shoutCount: view?.shouts.length ?? 0,
      effectCount: fortifyEffects(state?.effects ?? []).length + (view?.bound.length ?? 0),
      conditionCount: view?.conditions.length ?? 0,
      defenseCount: state?.addedDefenses.length ?? 0,
      wornCount: view?.wornEnchantments.length ?? 0,
    });
  });
  /** Only changes when a tab comes or goes (Powers), not when a count does. */
  private readonly ids = computed(() => this.tabs().map((t) => t.id as string), {
    equal: (a, b) => a.join() === b.join(),
  });

  /**
   * The tab shown: the remembered one at first, then the player's pick. If its tab goes away
   * (no Powers after levelling down), the first tab.
   */
  protected readonly selected = linkedSignal<string[], string>({
    source: this.ids,
    computation: (ids, previous) =>
      previous && ids.includes(previous.value)
        ? previous.value
        : rememberedTab(this.memoryKey, ids, ids[0]),
  });
  protected readonly shown = computed(() => this.selected() as ActionTabId);

  constructor() {
    forgetCollapsed(OLD_COLLAPSE_KEYS);
    effect(() => storeTab(this.memoryKey, this.selected()));
  }

  protected tabIdOf(id: string): string {
    return tabId('actions', id);
  }
  protected panelIdOf(id: string): string {
    return panelId('actions', id);
  }
}
