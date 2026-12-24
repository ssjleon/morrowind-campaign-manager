import { Component, computed, inject, input } from '@angular/core';
import { Spell } from '../../../models';
import { startingSpells } from '../../../rules/starting-spells';
import { schoolClass, SpellFact, spellFacts } from '../../../shared/spell-row/spell-facts';
import { orderBySchool, spellSections } from '../../../shared/spell-row/spell-filter';
import { SpellRow } from '../../../shared/spell-row/spell-row';
import { damageLabel, spellDamageViews } from '../../character-sheet/logic/spell-text';
import { DraftStore } from '../draft-store';
import { CreationData, findClass } from '../logic/creation-data';

/**
 * Step 6: the starting spells the class gets for free (Spellbook: starting spells in the
 * schools the class is proficient in). Nothing to choose; classes without schools get none.
 * Shown like the Spells tab: grouped by school, each row with its school's colour bar.
 */
@Component({
  selector: 'app-spells-step',
  imports: [SpellRow],
  template: `
    <h2 class="step-heading" tabindex="-1">Spells</h2>
    @if (sections().length) {
      <p class="intro">
        As a {{ cls()?.name }} you start with these spells for free, from the schools you are
        proficient in.
      </p>
      @for (section of sections(); track section.school) {
        <h3 class="school" [class]="schoolClass(section.school!)">{{ section.school }}</h3>
        <ul class="list">
          @for (s of section.spells; track s.id) {
            <li app-spell-row [spell]="s" [facts]="facts(s)" actions="price">
              <span actions class="free">Free</span>
            </li>
          }
        </ul>
      }
    } @else {
      <p>No starting spells.</p>
      <p class="note">
        Your class has no magic school proficiency. You can still learn Novice spells later, and
        cast them without your proficiency bonus.
      </p>
    }
  `,
  styleUrls: ['./step.scss'],
  styles: `
    @use 'sheet' as *;
    .school {
      @include school-heading;
      margin-top: 1rem;
    }
    .list {
      @include spell-list;
    }
    .free {
      @include muted-small;
    }
  `,
})
export class SpellsStep {
  private readonly store = inject(DraftStore);
  readonly data = input.required<CreationData>();

  protected readonly schoolClass = schoolClass;
  protected readonly cls = computed(() => findClass(this.data(), this.store.choices().classId));
  protected readonly sections = computed(() => {
    const cls = this.cls();
    if (!cls) return [];
    const spells = this.data().spells;
    const byName = [...startingSpells(cls, spells)].sort(
      (a, b) => a.levelRank - b.levelRank || a.name.localeCompare(b.name),
    );
    return spellSections(
      orderBySchool(
        byName,
        spells.schools.map((s) => s.name),
      ),
      true,
    );
  });

  protected facts(spell: Spell): SpellFact[] {
    return spellFacts(spell, spellDamageViews(spell).map(damageLabel));
  }
}
