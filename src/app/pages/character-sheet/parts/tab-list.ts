import { Component, ElementRef, input, model, viewChildren } from '@angular/core';

export interface TabDef<T extends string = string> {
  id: T;
  label: string;
  /** A small number after the label (what is on or left); 0 or none shows nothing. */
  count?: number;
  /** What the count means for screen readers, e.g. "on" -> "Fortify & toggles, 1 on". */
  countLabel?: string;
}

/** Ids shared by a tab and its panel: `${prefix}-tab-${id}` / `${prefix}-panel-${id}`. */
export function tabId(prefix: string, id: string): string {
  return `${prefix}-tab-${id}`;
}
export function panelId(prefix: string, id: string): string {
  return `${prefix}-panel-${id}`;
}

/**
 * An ARIA tab list: only the selected tab is in the Tab order, the arrow keys move between
 * tabs (and select them), Home and End jump to the first and last. The parent renders the
 * panels with role="tabpanel", id panelId(...) and aria-labelledby tabId(...).
 */
@Component({
  selector: 'app-tab-list',
  template: `
    <div class="tabs" role="tablist" [attr.aria-label]="label()">
      @for (tab of tabs(); track tab.id; let i = $index) {
        <button
          #tab
          type="button"
          role="tab"
          class="tab"
          [id]="tabIdOf(tab.id)"
          [attr.aria-controls]="panelIdOf(tab.id)"
          [attr.aria-selected]="selected() === tab.id"
          [tabIndex]="selected() === tab.id ? 0 : -1"
          (click)="selected.set(tab.id)"
          (keydown)="onKeydown($event, i)"
        >
          {{ tab.label }}
          @if (tab.count) {
            <span class="count" aria-hidden="true">{{ tab.count }}</span>
            <span class="visually-hidden">, {{ tab.count }} {{ tab.countLabel }}</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    @use 'mixins' as *;
    @use 'tokens' as *;
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1;
    }
    .tab {
      @include tab-button;
      flex: 1 0 auto;
      padding-inline: $space-3;
    }
    .count {
      margin-left: $space-1;
      color: $color-text-muted;
      font-size: $font-size-small;
    }
  `,
})
export class TabList {
  readonly tabs = input.required<TabDef[]>();
  readonly selected = model.required<string>();
  /** Names the tab list for screen readers, e.g. "Sheet sections". */
  readonly label = input.required<string>();
  /** Keeps ids unique when a page has two tab lists. */
  readonly prefix = input.required<string>();

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('tab');

  protected tabIdOf(id: string): string {
    return tabId(this.prefix(), id);
  }
  protected panelIdOf(id: string): string {
    return panelId(this.prefix(), id);
  }

  protected onKeydown(event: KeyboardEvent, index: number): void {
    const count = this.tabs().length;
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (index + 1) % count
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (index - 1 + count) % count
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    this.selected.set(this.tabs()[next].id);
    this.buttons()[next]?.nativeElement.focus();
  }
}
