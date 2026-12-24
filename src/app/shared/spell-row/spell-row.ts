import { Component, computed, input, model } from '@angular/core';
import { Spell } from '../../models';
import { InfoTip } from '../info-tip/info-tip';
import { schoolClass, SpellFact } from './spell-facts';

/** How wide the actions column is: Cast (sheet), Buy + Add (Spellbook), or the price. */
export type SpellRowActions = 'cast' | 'learn' | 'price';

/**
 * One spell as one unit, on the sheet's Spells tab and the Spellbook page, inside a
 * `<ul>`: `<li app-spell-row [spell]="..." [facts]="...">`.
 *
 * - Row 1: the name, the magicka cost and the actions (`[actions]` slot), in fixed columns.
 * - Row 2: the school (written, in its colour) and the facts in one quiet line.
 * - `[status]` slot: a line that must stay visible (why Cast is blocked, "Learned ...").
 * - "Description", expandable: the description and the default slot.
 *
 * A bar in the school's colour runs down the left; the list draws the dividers between
 * spells (`li + li`), never inside one.
 */
@Component({
  selector: 'li[app-spell-row]',
  imports: [InfoTip],
  host: { '[class]': 'hostClass()' },
  template: `
    <div class="line">
      <span class="name">{{ spell().name }}</span>
      <span class="cost">{{ spell().magicka }} magicka</span>
      <span class="actions"><ng-content select="[actions]" /></span>
    </div>
    <p class="facts">
      <span class="school-label">{{ spell().school }}</span>
      @for (f of facts(); track $index) {
        <span aria-hidden="true"> · </span>
        @if (asTip(f); as t) {
          <app-info-tip [label]="t.label" [text]="t.tip" />
        } @else {
          {{ f }}
        }
      }
    </p>
    <ng-content select="[status]" />
    <details [open]="expanded()" (toggle)="expanded.set($any($event.target).open)">
      <summary>Description</summary>
      <p class="description">{{ spell().description }}</p>
      <ng-content />
    </details>
  `,
  styleUrl: './spell-row.scss',
})
export class SpellRow {
  readonly spell = input.required<Spell>();
  /** Level, cast time, duration, hit/save, damage (see spellFacts()). */
  readonly facts = input.required<readonly SpellFact[]>();
  readonly actions = input<SpellRowActions>('cast');
  /** Whether the description is open; the Spellbook opens it to show why Buy is disabled. */
  readonly expanded = model(false);

  protected asTip(fact: SpellFact) {
    return typeof fact === 'string' ? null : fact;
  }

  protected readonly hostClass = computed(
    () => `spell ${schoolClass(this.spell().school)} actions-${this.actions()}`,
  );
}
