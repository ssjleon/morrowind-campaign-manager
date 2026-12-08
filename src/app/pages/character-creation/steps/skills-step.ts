import { Component, computed, inject, input } from '@angular/core';
import { CreationActions } from '../creation-actions';
import { DraftStore } from '../draft-store';
import { CreationData, findClass, findRace, skillName } from '../logic/creation-data';
import { formatMod } from './format';
import { restoreCheckbox } from './restore-input';

/**
 * Step 5: the class's fixed skill proficiencies, the "choose N" options as checkboxes
 * (the rest are disabled once N are ticked), Thief Expertise, and for reference the race's
 * skill bonuses and the saving throw proficiencies from the favored attributes.
 */
@Component({
  selector: 'app-skills-step',
  templateUrl: './skills-step.html',
  styleUrls: ['./step.scss'],
})
export class SkillsStep {
  private readonly store = inject(DraftStore);
  private readonly actions = inject(CreationActions);
  readonly data = input.required<CreationData>();

  protected readonly choices = this.store.choices;
  protected readonly cls = computed(() => findClass(this.data(), this.choices().classId));
  protected readonly race = computed(() => findRace(this.data(), this.choices().raceId));
  protected readonly chosen = computed(() => this.choices().chosenSkillProficiencies);
  protected readonly full = computed(
    () => this.chosen().length >= (this.cls()?.skillProficiencies.choose ?? 0),
  );
  protected readonly expertiseCount = computed(() => {
    const choice = this.cls()?.levelOneChoice;
    return choice?.kind === 'expertise' ? choice.count : 0;
  });
  /** Skills that can take Expertise: every skill proficiency, fixed and chosen. */
  protected readonly proficient = computed(() => [
    ...(this.cls()?.skillProficiencies.fixed ?? []),
    ...this.chosen(),
  ]);
  protected readonly savingThrows = computed(() => {
    const names = new Map(this.data().skills.attributes.map((a) => [a.id, a.name]));
    return (this.cls()?.savingThrows ?? []).map((a) => names.get(a)).join(' and ');
  });
  protected readonly formatMod = formatMod;

  protected name(id: string): string {
    return skillName(this.data(), id);
  }

  protected skillDescription(id: string): string {
    const skill = this.data().skills.skills.find((s) => s.id === id);
    if (!skill) return '';
    const names = new Map(this.data().skills.attributes.map((a) => [a.id, a.name]));
    return skill.attributes.map((a) => names.get(a)).join(' or ');
  }

  protected async toggleSkill(event: Event, id: string): Promise<void> {
    const on = (event.target as HTMLInputElement).checked;
    if (on) {
      if (this.full()) return restoreCheckbox(event, false);
      this.store.patch({ chosenSkillProficiencies: [...this.chosen(), id] });
      return;
    }
    // Unticking a skill with Expertise also clears that Expertise, after asking.
    const ok = await this.actions.change({ kind: 'skillOff', skillId: id });
    if (!ok) restoreCheckbox(event, true);
  }

  protected toggleExpertise(event: Event, id: string): void {
    const on = (event.target as HTMLInputElement).checked;
    const current = this.choices().expertiseSkillIds;
    if (on && current.length >= this.expertiseCount()) return restoreCheckbox(event, false);
    this.store.patch({
      expertiseSkillIds: on ? [...current, id] : current.filter((s) => s !== id),
    });
  }
}
