import { Component, computed, input } from '@angular/core';
import { CreationChoices } from '../../../models';
import { classColor } from '../../../shared/class-color';
import { CreationData, findBirthsign, findClass, findRace } from '../logic/creation-data';
import { summarize } from '../logic/summary';
import { formatMod } from '../steps/format';

/**
 * The live summary next to the wizard. Every number is a computed signal over the rules
 * functions (see logic/summary.ts), so it updates as soon as a choice changes. A dash means
 * a choice it needs is still missing.
 */
@Component({
  selector: 'app-creation-summary',
  templateUrl: './creation-summary.html',
  styleUrl: './creation-summary.scss',
})
export class CreationSummaryPanel {
  readonly data = input.required<CreationData>();
  readonly choices = input.required<CreationChoices>();

  protected readonly summary = computed(() => summarize(this.choices(), this.data()));
  protected readonly race = computed(() => findRace(this.data(), this.choices().raceId)?.name);
  protected readonly cls = computed(() => findClass(this.data(), this.choices().classId));
  protected readonly birthsign = computed(
    () => findBirthsign(this.data(), this.choices().birthsignId)?.name,
  );
  protected readonly sex = computed(() => {
    const sex = this.choices().sex;
    return sex === 'male' ? 'Male' : sex === 'female' ? 'Female' : undefined;
  });

  protected readonly formatMod = formatMod;
  protected readonly classColor = classColor;
}
