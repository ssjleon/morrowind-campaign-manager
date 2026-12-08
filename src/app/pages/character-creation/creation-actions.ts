import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { RandomSource } from '../../rules/dice';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DraftStore } from './draft-store';
import { CreationData } from './logic/creation-data';
import { applyChange, CreationChange } from './logic/invalidation';

/** The dice roller's random source. Tests provide a fixed sequence. */
export const DICE_RANDOM = new InjectionToken<RandomSource>('DICE_RANDOM', {
  providedIn: 'root',
  factory: () => Math.random,
});

/**
 * Shared by the wizard page and its steps (provided by the page): the loaded rules data,
 * the dice, and changes that may clear later choices.
 */
@Injectable()
export class CreationActions {
  private readonly store = inject(DraftStore);
  private readonly confirm = inject(ConfirmService);
  readonly random = inject(DICE_RANDOM);

  /** Set by the page once the rules data has loaded. */
  readonly data = signal<CreationData | null>(null);

  /**
   * Applies a change. If it would clear later choices, the player is asked first, with a
   * list of what goes; returns false (and changes nothing) if they cancel.
   */
  async change(change: CreationChange): Promise<boolean> {
    const data = this.data();
    if (!data) return false;
    const { patch, lost } = applyChange(this.store.choices(), change, data);
    if (lost.length) {
      const ok = await this.confirm.ask({
        title: 'Change this choice?',
        message: 'This change clears choices that no longer fit:',
        items: lost,
        confirmLabel: 'Change and clear',
        cancelLabel: 'Keep my choices',
      });
      if (!ok) return false;
    }
    if (Object.keys(patch).length) this.store.patch(patch);
    return true;
  }
}
