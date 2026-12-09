import { Component, computed, inject, signal } from '@angular/core';
import { RollPart } from '../../../models';
import { formatBonus, formatParts, sumParts } from '../../../rules/roll-parts';
import { Panel } from '../../../shared/panel/panel';
import { AttributeView, SkillView } from '../logic/derive';
import { SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

const SHARED_STYLES = `
  @use 'tokens' as *;
  @use 'mixins' as *;
  @use 'sheet' as *;
  .list {
    @include plain-list;
  }
  .row {
    @include list-row;
    align-items: center;
    padding-block: 0.125rem;
  }
  .name {
    flex: 1;
  }
  .meta {
    @include muted-small;
    min-width: 2.25rem;
  }
  .mark {
    @include muted-small;
    min-width: 4.5rem;
  }
  .legend {
    @include muted-small;
    margin: 0 0 $space-2;
  }
  .group {
    margin: $space-3 0 $space-1;
    font-size: $font-size-small;
    color: $color-heading;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .passives {
    display: flex;
    flex-wrap: wrap;
    gap: $space-1 $space-4;
    margin: 0 0 $space-2;
  }
  .passive {
    position: relative;
  }
  .passive-button {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: help;
    &:focus-visible {
      @include focus-ring;
    }
  }
  .passive-value {
    font-family: $font-heading;
    color: $color-heading;
  }
  .breakdown {
    display: none;
    position: absolute;
    z-index: 2;
    top: 100%;
    left: 0;
    width: max-content;
    max-width: 16rem;
    margin: $space-1 0 0;
    padding: $space-1 $space-2;
    border: 1px solid $color-brass;
    background: $color-page;
    font-size: $font-size-small;
  }
  .passive:hover .breakdown,
  .passive:focus-within .breakdown,
  .breakdown.open {
    display: block;
  }
`;

/**
 * Saving throws: proficient in the class's two favored attributes (and subclass grants).
 * Saves can be rolled while collapsed; Strength and Agility saves fail automatically while
 * Paralyzed, Stunned or Unconscious.
 */
@Component({
  selector: 'app-saves-panel',
  imports: [Panel, RollButton],
  template: `
    <app-panel heading="Saving throws">
      <ul class="list">
        @for (a of view().attributes; track a.id) {
          <li class="row">
            <span class="name">{{ a.name }}</span>
            <span class="mark">{{ a.saveProficient ? 'Proficient' : '' }}</span>
            <app-roll-button
              [text]="bonus(a.save)"
              [label]="a.name + ' saving throw'"
              [run]="roll(a)"
            />
          </li>
        }
      </ul>
    </app-panel>
  `,
  styles: SHARED_STYLES,
})
export class SavesPanel {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly view = computed(() => this.store.view()!);

  protected bonus(parts: RollPart[]): string {
    return formatBonus(sumParts(parts));
  }

  protected roll(a: AttributeView) {
    const title = `${a.name} saving throw`;
    return () =>
      a.saveAutoFail
        ? this.roller.autoFail(title, a.saveAutoFail)
        : this.roller.rollD20({ title, parts: a.save });
  }
}

/** The Basic Rules' three skill groups (skills.json categories). */
const SKILL_GROUPS: { heading: string; categories: string[] }[] = [
  { heading: 'Combat skills', categories: ['combat', 'armor'] },
  { heading: 'Magic skills', categories: ['magic'] },
  { heading: 'Additional skills', categories: ['additional'] },
];

/**
 * Skill checks, each with its attribute and proficiency (Expertise doubles it), in the
 * Basic Rules' groups, with Passive Perception and Bargaining at the top.
 */
@Component({
  selector: 'app-skills-panel',
  imports: [Panel, RollButton],
  template: `
    <app-panel heading="Skills">
      <div class="passives">
        @for (p of view().passives; track p.name) {
          <div class="passive">
            <button
              type="button"
              class="passive-button"
              [attr.aria-describedby]="'passive-' + $index"
              [attr.aria-expanded]="openPassive() === p.name"
              (click)="togglePassive(p.name)"
              (keydown.escape)="openPassive.set(null)"
            >
              {{ p.name }} <span class="passive-value">{{ p.total }}</span>
            </button>
            <p
              class="breakdown"
              role="tooltip"
              [id]="'passive-' + $index"
              [class.open]="openPassive() === p.name"
            >
              {{ breakdown(p.parts, p.total) }}
            </p>
          </div>
        }
      </div>
      <p class="legend">P: proficient · E: expertise</p>
      @for (g of groups(); track g.heading) {
        <h3 class="group">{{ g.heading }}</h3>
        <ul class="list">
          @for (s of g.skills; track s.skill.id) {
            <li class="row">
              <span class="name">{{ s.skill.name }}</span>
              <span class="meta">{{ s.abbr }}</span>
              <span class="meta" [attr.aria-label]="training(s)">{{
                s.expertise ? 'E' : s.proficient ? 'P' : ''
              }}</span>
              <app-roll-button
                [text]="bonus(s.bonus)"
                [label]="s.skill.name + ' check'"
                [blocked]="view().actProblem"
                [run]="roll(s)"
              />
            </li>
          }
        </ul>
      }
    </app-panel>
  `,
  styles: SHARED_STYLES,
})
export class SkillsPanel {
  private readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly bonus = formatBonus;

  protected training(s: SkillView): string | null {
    return s.expertise ? 'Expertise' : s.proficient ? 'Proficient' : null;
  }

  protected roll(s: SkillView) {
    return () =>
      this.roller.rollD20({
        title: `${s.skill.name} check`,
        parts: s.parts,
        note: this.view().checkNotes.join('. ') || null,
      });
  }

  protected readonly groups = computed(() => {
    const skills = this.view().skills;
    return SKILL_GROUPS.map((g) => ({
      heading: g.heading,
      skills: skills.filter((s) => g.categories.includes(s.skill.category)),
    }));
  });

  protected readonly openPassive = signal<string | null>(null);

  protected togglePassive(name: string): void {
    this.openPassive.update((open) => (open === name ? null : name));
  }

  protected breakdown(parts: RollPart[], total: number): string {
    return `${formatParts(parts)} = ${total}`;
  }
}
