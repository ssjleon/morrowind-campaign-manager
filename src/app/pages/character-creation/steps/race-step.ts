import { Component, computed, inject, input } from '@angular/core';
import { Race, Sex } from '../../../models';
import { portraitAlt, racePortrait } from '../../../shared/art/art';
import { DraftStore } from '../draft-store';
import { CreationData, findRace } from '../logic/creation-data';
import { formatBonuses, formatMod } from './format';

/** Step 1: the race, then the sex (the race's attribute bonuses depend on it). */
@Component({
  selector: 'app-race-step',
  templateUrl: './race-step.html',
  styleUrls: ['./step.scss', './race-step.scss'],
})
export class RaceStep {
  private readonly store = inject(DraftStore);
  readonly data = input.required<CreationData>();

  protected readonly choices = this.store.choices;
  protected readonly race = computed(() => findRace(this.data(), this.choices().raceId));
  protected readonly sexes: { id: Sex; label: string }[] = [
    { id: 'male', label: 'Male' },
    { id: 'female', label: 'Female' },
  ];
  protected readonly formatMod = formatMod;
  protected readonly racePortrait = racePortrait;
  protected readonly portraitAlt = portraitAlt;

  // Race and sex change nothing that comes later, so no confirmation is needed.
  protected pickRace(id: string): void {
    this.store.patch({ raceId: id });
  }

  protected pickSex(sex: Sex): void {
    this.store.patch({ sex });
  }

  protected attributeBonuses(race: Race, sex: Sex): string {
    const names = new Map(this.data().skills.attributes.map((a) => [a.id, a.name]));
    return formatBonuses(
      race.attributeBonuses[sex].map((b) => ({ name: names.get(b.attribute)!, value: b.value })),
    );
  }

  protected skillBonuses(race: Race): string {
    return formatBonuses(race.skillBonuses.map((b) => ({ name: b.skill, value: b.value })));
  }
}
