import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { Birthsign, BirthsignGroup, RollMethod } from '../../../models';
import { rollWarwyrd, warwyrdValue } from '../../../rules/dice';
import { averageRoll, isValidRoll } from '../../../rules/rolls';
import { CreationActions } from '../creation-actions';
import { DraftStore } from '../draft-store';
import { CreationData, findBirthsign, WARRIOR_SIGN } from '../logic/creation-data';
import { restoreRadios } from './restore-input';

const GROUPS: BirthsignGroup[] = ['The Guardians', 'The Serpent', 'The Charges'];

/**
 * Step 3: the birthsign, grouped as in the Basic Rules. For The Warrior, the Warwyrd
 * (3d4, keep the highest): the app rolls it when the sign is picked, and the player can type
 * their own roll or take the average (3) instead. There is no reroll button.
 */
@Component({
  selector: 'app-birthsign-step',
  templateUrl: './birthsign-step.html',
  styleUrls: ['./step.scss', './birthsign-step.scss'],
})
export class BirthsignStep {
  private readonly store = inject(DraftStore);
  private readonly actions = inject(CreationActions);
  readonly data = input.required<CreationData>();

  protected readonly choices = this.store.choices;
  protected readonly sign = computed(() => findBirthsign(this.data(), this.choices().birthsignId));
  protected readonly groups = computed(() =>
    GROUPS.map((name) => ({
      name,
      signs: this.data().birthsigns.filter((b) => b.group === name),
    })).filter((g) => g.signs.length),
  );
  protected readonly isWarrior = computed(() => this.choices().birthsignId === WARRIOR_SIGN);
  protected readonly average = averageRoll('warwyrd');

  /**
   * Which Warwyrd option is selected. Follows the saved roll, but can be 'manual' while the
   * typed number is still invalid (and nothing is saved).
   */
  protected readonly method = linkedSignal<RollMethod | null>(
    () => this.choices().birthsignRoll?.method ?? null,
  );
  protected readonly manualText = linkedSignal(() => {
    const roll = this.choices().birthsignRoll;
    return roll?.method === 'manual' ? String(roll.value) : '';
  });
  protected readonly manualError = computed(() => {
    const text = this.manualText().trim();
    return this.method() === 'manual' && text !== '' && !isValidRoll('warwyrd', Number(text))
      ? 'Enter a whole number from 1 to 4.'
      : null;
  });

  protected keptIndex(dice: number[]): number {
    return dice.indexOf(warwyrdValue(dice));
  }

  /** Picking The Warrior rolls the Warwyrd straight away; leaving it asks first. */
  protected async pickSign(event: Event, sign: Birthsign): Promise<void> {
    const previous = this.choices().birthsignId;
    const warwyrdDice = sign.id === WARRIOR_SIGN ? rollWarwyrd(this.actions.random) : undefined;
    const ok = await this.actions.change({ kind: 'birthsign', birthsignId: sign.id, warwyrdDice });
    if (!ok) restoreRadios(event, previous);
  }

  protected useRolled(): void {
    let dice = this.choices().warwyrdDice;
    // Only when no roll exists yet (e.g. an older draft): never a free reroll.
    if (!dice) dice = rollWarwyrd(this.actions.random);
    this.method.set('rolled');
    this.store.patch({
      warwyrdDice: dice,
      birthsignRoll: { method: 'rolled', value: warwyrdValue(dice) },
    });
  }

  protected useManual(): void {
    this.method.set('manual');
    this.saveManual(this.manualText());
  }

  protected useAverage(): void {
    this.method.set('average');
    this.store.patch({ birthsignRoll: { method: 'average', value: this.average } });
  }

  protected typeManual(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.manualText.set(text);
    this.saveManual(text);
  }

  /** A valid typed roll is saved; anything else leaves no roll, so Next stays disabled. */
  private saveManual(text: string): void {
    const value = Number(text);
    const valid = text.trim() !== '' && isValidRoll('warwyrd', value);
    this.store.patch({ birthsignRoll: valid ? { method: 'manual', value } : null });
  }
}
