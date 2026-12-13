import { Component, computed, inject, input, output } from '@angular/core';
import { CreationStep } from '../../../models';
import { startingSpells } from '../../../rules/starting-spells';
import { classColor } from '../../../shared/class-color';
import { DraftStore } from '../draft-store';
import {
  CreationData,
  findBirthsign,
  findClass,
  findRace,
  skillName,
  WARRIOR_SIGN,
} from '../logic/creation-data';
import { STEP_LABELS } from '../logic/steps';
import { summarize } from '../logic/summary';
import { formatMod } from './format';

/** Step 7: every choice on one page, with Edit buttons, and the final numbers. */
@Component({
  selector: 'app-review-step',
  templateUrl: './review-step.html',
  styleUrls: ['./step.scss', './review-step.scss'],
})
export class ReviewStep {
  private readonly store = inject(DraftStore);
  readonly data = input.required<CreationData>();
  /** Asks the page to go back to a step. */
  readonly edit = output<CreationStep>();

  protected readonly choices = this.store.choices;
  protected readonly race = computed(() => findRace(this.data(), this.choices().raceId));
  protected readonly cls = computed(() => findClass(this.data(), this.choices().classId));
  protected readonly sign = computed(() => findBirthsign(this.data(), this.choices().birthsignId));
  protected readonly summary = computed(() => summarize(this.choices(), this.data()));
  protected readonly spells = computed(() => {
    const cls = this.cls();
    return cls ? startingSpells(cls, this.data().spells).map((s) => s.name) : [];
  });
  protected readonly isWarrior = computed(() => this.choices().birthsignId === WARRIOR_SIGN);
  protected readonly labels = STEP_LABELS;
  protected readonly formatMod = formatMod;
  protected readonly classColor = classColor;

  protected skills(ids: string[]): string {
    return ids.length ? ids.map((id) => skillName(this.data(), id)).join(', ') : 'None';
  }

  protected rollMethod(): string {
    const roll = this.choices().birthsignRoll;
    if (!roll || roll.value === null) return '—';
    const how = { rolled: 'rolled here', manual: 'your own roll', average: 'average' }[roll.method];
    return `${roll.value} (${how})`;
  }
}
