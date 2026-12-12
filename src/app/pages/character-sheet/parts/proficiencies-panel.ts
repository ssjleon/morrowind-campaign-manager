import { Component, computed, inject, input, signal } from '@angular/core';
import { Panel } from '../../../shared/panel/panel';
import { proficiencyGroups } from '../logic/proficiency-groups';
import { SheetStore } from '../sheet-store';

/**
 * What the character is proficient in, grouped: armor, weapons, magic (caster track and the
 * highest spell level learnable now), saving throws and skills (E: expertise). Each entry
 * shows its source (class, subclass, race) on hover, focus or tap. On phones (`compact`)
 * the groups start closed.
 */
@Component({
  selector: 'app-proficiencies-panel',
  imports: [Panel],
  template: `
    <app-panel heading="Proficiencies" collapseKey="proficiencies">
      @for (group of groups(); track group.id) {
        <details class="group" [open]="!compact()">
          <summary>{{ group.title }}</summary>
          @if (group.entries.length) {
            <ul class="entries">
              @for (e of group.entries; track e.label) {
                @let key = group.id + ':' + e.label;
                <li class="entry">
                  <button
                    type="button"
                    class="entry-button"
                    [attr.aria-describedby]="tipId(key)"
                    [attr.aria-expanded]="open() === key"
                    (click)="toggle(key)"
                    (keydown.escape)="open.set(null)"
                  >
                    {{ e.label }}
                    @if (e.mark) {
                      <span class="mark" aria-label="expertise">{{ e.mark }}</span>
                    }
                  </button>
                  <span
                    class="source"
                    role="tooltip"
                    [id]="tipId(key)"
                    [class.open]="open() === key"
                  >
                    From {{ e.sources }}
                  </span>
                </li>
              }
            </ul>
          } @else {
            <p class="note">{{ group.empty }}</p>
          }
          @if (group.note) {
            <p class="note">{{ group.note }}</p>
          }
        </details>
      }
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .group + .group {
      margin-top: $space-1;
    }
    summary {
      font-family: $font-heading;
      color: $color-heading;
      cursor: pointer;
      &:focus-visible {
        @include focus-ring;
      }
    }
    .entries {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-3;
      margin: $space-1 0;
    }
    .entry {
      position: relative;
    }
    .entry-button {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      font-size: $font-size-small;
      text-align: left;
      cursor: help;
      &:focus-visible {
        @include focus-ring;
      }
    }
    .mark {
      margin-left: 0.25em;
      color: $color-heading;
    }
    .source {
      display: none;
      position: absolute;
      z-index: 2;
      top: 100%;
      left: 0;
      width: max-content;
      max-width: 16rem;
      margin-top: $space-1;
      padding: $space-1 $space-2;
      border: 1px solid $color-brass;
      background: $color-page;
      font-size: $font-size-small;
    }
    .entry:hover .source,
    .entry:focus-within .source,
    .source.open {
      display: block;
    }
    .note {
      @include muted-small;
      margin: $space-1 0;
    }
  `,
})
export class ProficienciesPanel {
  private readonly store = inject(SheetStore);
  /** Phones: the groups start closed. */
  readonly compact = input(false);

  protected readonly groups = computed(() => proficiencyGroups(this.store.view()!));
  protected readonly open = signal<string | null>(null);

  protected toggle(key: string): void {
    this.open.update((current) => (current === key ? null : key));
  }

  protected tipId(key: string): string {
    return 'prof-' + key.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }
}
