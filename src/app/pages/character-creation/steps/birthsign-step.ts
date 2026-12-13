import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  viewChild,
} from '@angular/core';
import { Birthsign, BirthsignGroup, RollMethod } from '../../../models';
import { rollWarwyrd, warwyrdValue } from '../../../rules/dice';
import { averageRoll, isValidRoll } from '../../../rules/rolls';
import { birthsignIcon } from '../../../shared/art/art';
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
  protected readonly birthsignIcon = birthsignIcon;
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
   * Which Warwyrd option is selected, read straight from the saved roll. "Enter my own
   * roll" is saved even before a valid number is typed (see DraftRoll), so the option and
   * its field stay visible, and come back when the draft is reopened.
   */
  protected readonly method = computed<RollMethod | null>(
    () => this.choices().birthsignRoll?.method ?? null,
  );
  protected readonly manualValue = computed(() => {
    const roll = this.choices().birthsignRoll;
    return roll?.method === 'manual' ? roll.value : null;
  });
  protected readonly manualError = computed(() => {
    const value = this.manualValue();
    return value !== null && !isValidRoll('warwyrd', value)
      ? 'Enter a whole number from 1 to 4.'
      : null;
  });

  private readonly manualInput = viewChild<ElementRef<HTMLInputElement>>('manualInput');
  private readonly injector = inject(Injector);

  protected keptIndex(dice: number[]): number {
    return dice.indexOf(warwyrdValue(dice));
  }

  protected result(dice: number[]): number {
    return warwyrdValue(dice);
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
    this.store.patch({
      warwyrdDice: dice,
      birthsignRoll: { method: 'rolled', value: warwyrdValue(dice) },
    });
  }

  /** Shows the "Your roll" field (empty) and moves the focus into it. */
  protected useManual(): void {
    this.store.patch({ birthsignRoll: { method: 'manual', value: null } });
    // The field only exists after the next render, so focus it then.
    afterNextRender(() => this.manualInput()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected useAverage(): void {
    this.store.patch({ birthsignRoll: { method: 'average', value: this.average } });
  }

  /**
   * Saves whatever number is typed, even an invalid one, so it is shown again on reload;
   * the step's problems keep Next disabled until it is 1-4. An empty field saves null.
   */
  protected typeManual(event: Event): void {
    const text = (event.target as HTMLInputElement).value.trim();
    const value = text === '' ? null : Number(text);
    this.store.patch({
      birthsignRoll: {
        method: 'manual',
        value: value !== null && Number.isFinite(value) ? value : null,
      },
    });
  }
}
