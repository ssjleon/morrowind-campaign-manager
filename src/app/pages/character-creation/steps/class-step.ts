import { Component, computed, inject, input } from '@angular/core';
import { CharacterClass, FightingStyle } from '../../../models';
import { classColor } from '../../../shared/class-color';
import { CreationActions } from '../creation-actions';
import { DraftStore } from '../draft-store';
import { CreationData, findClass, skillName } from '../logic/creation-data';
import { restoreRadios } from './restore-input';

/** Step 2: the class, and a Fighting Style for the Warrior and the Archer. */
@Component({
  selector: 'app-class-step',
  templateUrl: './class-step.html',
  styleUrls: ['./step.scss', './class-step.scss'],
})
export class ClassStep {
  private readonly store = inject(DraftStore);
  private readonly actions = inject(CreationActions);
  readonly data = input.required<CreationData>();

  protected readonly choices = this.store.choices;
  protected readonly classColor = classColor;
  protected readonly cls = computed(() => findClass(this.data(), this.choices().classId));
  protected readonly styles = computed((): FightingStyle[] => {
    const choice = this.cls()?.levelOneChoice;
    return choice?.kind === 'fightingStyle' ? choice.options : [];
  });

  /** A new class clears the class's later choices, after asking (see invalidation.ts). */
  protected async pickClass(event: Event, classId: string): Promise<void> {
    const previous = this.choices().classId;
    const ok = await this.actions.change({ kind: 'class', classId });
    if (!ok) restoreRadios(event, previous);
  }

  protected pickStyle(name: string): void {
    this.store.patch({ fightingStyle: name });
  }

  protected attributeNames(cls: CharacterClass): string {
    const names = new Map(this.data().skills.attributes.map((a) => [a.id, a.name]));
    return cls.favoredAttributes.map((a) => names.get(a)).join(' and ');
  }

  protected skillsText(cls: CharacterClass): string {
    const { fixed, choose, options } = cls.skillProficiencies;
    const name = (id: string) => skillName(this.data(), id);
    return `${fixed.map(name).join(', ')}, plus ${choose} of: ${options.map(name).join(', ')}`;
  }

  protected subclassNames(cls: CharacterClass): string {
    const names = cls.subclasses.map((s) => s.name);
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
  }

  protected levelOneFeatures(cls: CharacterClass) {
    return cls.features.filter((f) => f.level === 1);
  }
}
