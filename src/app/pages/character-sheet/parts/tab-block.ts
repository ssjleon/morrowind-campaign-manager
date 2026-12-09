import { Component, effect, input, model, OnInit } from '@angular/core';
import { panelId, TabDef, tabId, TabList } from './tab-list';
import { rememberedTab, storeTab } from './tab-memory';

/**
 * Tabs inside a panel that show one group at a time (Attributes / Saving Throws, the
 * skill groups): the tab list plus the tab panel around the projected content. The parent
 * reads `selected` (two-way bound, or through a template reference) to pick what to show.
 *
 * With `memoryKey` the last tab chosen is kept in localStorage (see tab-memory.ts) and
 * comes back on the next visit.
 */
@Component({
  selector: 'app-tab-block',
  imports: [TabList],
  template: `
    <app-tab-list [prefix]="prefix()" [label]="label()" [tabs]="tabs()" [(selected)]="selected" />
    <div
      class="panel"
      role="tabpanel"
      tabindex="0"
      [id]="panelIdOf(selected())"
      [attr.aria-labelledby]="tabIdOf(selected())"
    >
      <ng-content />
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    :host {
      display: block;
    }
    .panel {
      padding-top: $space-2;
      &:focus-visible {
        @include focus-ring;
      }
    }
  `,
})
export class TabBlock implements OnInit {
  readonly tabs = input.required<TabDef[]>();
  readonly label = input.required<string>();
  /** Keeps ids unique on the page, e.g. "skills". */
  readonly prefix = input.required<string>();
  /** localStorage key for the last tab chosen; none = not remembered. */
  readonly memoryKey = input<string | null>(null);
  /** The shown tab's id; the first tab until set. */
  readonly selected = model('');
  /** Nothing is stored before the remembered tab has been read. */
  private ready = false;

  constructor() {
    effect(() => {
      const key = this.memoryKey();
      const id = this.selected();
      if (this.ready && key && id) storeTab(key, id);
    });
  }

  ngOnInit(): void {
    const ids = this.tabs().map((t) => t.id);
    const start = ids.includes(this.selected()) ? this.selected() : ids[0];
    const key = this.memoryKey();
    this.selected.set(key ? rememberedTab(key, ids, start) : start);
    this.ready = true;
  }

  protected tabIdOf(id: string): string {
    return tabId(this.prefix(), id);
  }
  protected panelIdOf(id: string): string {
    return panelId(this.prefix(), id);
  }
}
