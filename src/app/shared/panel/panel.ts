import { Component, input } from '@angular/core';

let nextId = 0;

/**
 * The framed box every screen is built from: near-black, brass bevelled border, and the
 * title in a small tab centred on the top border. Content goes between the tags:
 *
 *   <app-panel heading="My characters">...</app-panel>
 *
 * `level` sets the heading level of the title for screen readers (default 2).
 */
@Component({
  selector: 'app-panel',
  templateUrl: './panel.html',
  styleUrl: './panel.scss',
})
export class Panel {
  readonly heading = input.required<string>();
  readonly level = input<number>(2);
  protected readonly titleId = `panel-title-${nextId++}`;
}
