import { Component, computed, inject, input } from '@angular/core';
import { startingSpells } from '../../../rules/starting-spells';
import { DraftStore } from '../draft-store';
import { CreationData, findClass } from '../logic/creation-data';

/**
 * Step 6: the starting spells the class gets for free (Spellbook: starting spells in the
 * schools the class is proficient in). Nothing to choose; classes without schools get none.
 */
@Component({
  selector: 'app-spells-step',
  template: `
    <h2 class="step-heading" tabindex="-1">Spells</h2>
    @if (spells().length) {
      <p class="intro">
        As a {{ cls()?.name }} you start with these spells for free, from the schools you are
        proficient in.
      </p>
      <ul class="spells">
        @for (s of spells(); track s.id) {
          <li class="details">
            <h3>{{ s.name }}</h3>
            <p class="feature-meta">
              {{ s.school }} · {{ s.level }} · {{ s.magicka }} magicka · {{ s.castTime }}
            </p>
            <p>{{ s.description }}</p>
          </li>
        }
      </ul>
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
    .spells {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    h3 {
      margin-top: 0;
    }
  `,
})
export class SpellsStep {
  private readonly store = inject(DraftStore);
  readonly data = input.required<CreationData>();

  protected readonly cls = computed(() => findClass(this.data(), this.store.choices().classId));
  protected readonly spells = computed(() => {
    const cls = this.cls();
    return cls ? startingSpells(cls, this.data().spells) : [];
  });
}
