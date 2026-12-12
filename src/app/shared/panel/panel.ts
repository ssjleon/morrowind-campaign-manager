import { Component, input, linkedSignal } from '@angular/core';
import { isCollapsed, storeCollapsed } from './collapse-memory';

let nextId = 0;

/**
 * The framed box every screen is built from: near-black, brass bevelled border, and the
 * title in a small tab centred on the top border. Content goes between the tags:
 *
 *   <app-panel heading="My characters">...</app-panel>
 *
 * `level` sets the heading level of the title for screen readers (default 2).
 *
 * With `collapseKey` the title is a button that folds the content away, remembered in this
 * browser under that key. The content is hidden, not destroyed, so what was typed in it stays.
 * `plain` drops the frame, for a panel inside something that already has one.
 */
@Component({
  selector: 'app-panel',
  templateUrl: './panel.html',
  styleUrl: './panel.scss',
  host: { '[class.plain-host]': 'plain()' },
})
export class Panel {
  readonly heading = input.required<string>();
  readonly level = input<number>(2);
  readonly collapseKey = input<string | null>(null);
  readonly plain = input(false);

  private readonly id = nextId++;
  protected readonly titleId = `panel-title-${this.id}`;
  protected readonly bodyId = `panel-body-${this.id}`;

  /** linkedSignal: starts from the stored value of the key, then follows the button. */
  protected readonly collapsed = linkedSignal(() => {
    const key = this.collapseKey();
    return key !== null && isCollapsed(key);
  });

  protected toggle(): void {
    const key = this.collapseKey();
    if (key === null) return;
    this.collapsed.update((c) => !c);
    storeCollapsed(key, this.collapsed());
  }
}
