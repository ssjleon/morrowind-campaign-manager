import { Component, computed, inject } from '@angular/core';
import { RollPart } from '../../../models';
import { formatBonus, sumParts } from '../../../rules/roll-parts';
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
`;

/** Saving throws: proficient in the class's two favored attributes. Saves can be rolled while collapsed. */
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
    return () => this.roller.rollD20({ title: `${a.name} saving throw`, parts: a.save });
  }
}

/** Skill checks, each with its attribute and proficiency (Expertise doubles it). */
@Component({
  selector: 'app-skills-panel',
  imports: [Panel, RollButton],
  template: `
    <app-panel heading="Skills">
      <p class="legend">P: proficient · E: expertise</p>
      <ul class="list">
        @for (s of view().skills; track s.skill.id) {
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
    return () => this.roller.rollD20({ title: `${s.skill.name} check`, parts: s.parts });
  }
}
