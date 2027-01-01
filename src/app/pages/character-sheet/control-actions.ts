import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { CONTROLS, ControlRequest } from '../../rules/controlled';
import { BestiaryService } from '../../encounters/bestiary.service';
import { maxMagickaOf } from '../../rules/creature-pools';
import { ControlPick, saveQuestion, takeControl } from './logic/control-results';
import { ActionResult } from './logic/actions';
import { SheetState } from './logic/derive';
import { newEffectId } from './logic/spell-effects';
import { ControlDialogService } from './parts/control-dialog';
import { SheetStore } from './sheet-store';
import { SummonPlaces } from './summon-places';

/** "Did it fail its save?" for one cast or use that is already paid. */
export interface SaveQuestion {
  id: number;
  /** "Command Creature (DC 16): did it fail its save?" */
  text: string;
  /** False once it is answered (a creature was taken, or No). */
  isOpen: () => boolean;
  /** Opens the picker; the question stays when it is closed without a creature. */
  yes: () => Promise<void>;
  no: () => void;
}

/**
 * Taking over a creature (Beast Tongue, the Command spells, scrolls and items, Command the Dead).
 * Provided by the page. The open save questions live only here, never in Firestore: the result of
 * the cast and the lines under the header (parts/control-questions.ts) show the same ones, so
 * closing a result never loses one.
 */
@Injectable()
export class ControlActions {
  private readonly store = inject(SheetStore);
  private readonly places = inject(SummonPlaces);
  private readonly bestiary = inject(BestiaryService);
  private readonly dialog = inject(ControlDialogService);

  private readonly open = signal<readonly SaveQuestion[]>([]);
  /** The questions not answered yet, oldest first. */
  readonly questions = this.open.asReadonly();
  /** Why the last creature couldn't be taken. */
  readonly problem = signal<string | null>(null);

  private nextId = 1;
  private busy = false;

  constructor() {
    // Another character: its questions are its own.
    const character = computed(() => this.store.character()?.id ?? null);
    effect(() => {
      character();
      untracked(() => {
        this.open.set([]);
        this.problem.set(null);
      });
    });
  }

  /** One question per request, once the magicka, scroll, charge or use is paid. */
  askSaves(requests: readonly ControlRequest[]): SaveQuestion[] {
    if (this.store.readOnly()) return [];
    const added = requests.map((request): SaveQuestion => {
      const id = this.nextId++;
      return {
        id,
        text: saveQuestion(request),
        isOpen: () => this.open().some((q) => q.id === id),
        yes: () => this.yes(id, request),
        no: () => this.close(id),
      };
    });
    this.open.update((list) => [...list, ...added]);
    return added;
  }

  /** The picker, then which creature it replaces; null when the player closes either. */
  async pick(request: ControlRequest): Promise<ControlPick | null> {
    const picked = await this.dialog.pick(request);
    if (!picked) return null;
    const replaces =
      CONTROLS[request.control].by === 'command' ? await this.places.ask([picked.entry.name]) : [];
    const block = this.bestiary.block(picked.entry.key);
    const maximums = block && { magicka: maxMagickaOf(block), fatigue: block.fatigue };
    return replaces && { request, ...picked, replaces, maximums };
  }

  /** The creature joins `state` (as it is now, or after a use paid in the same write). */
  result(state: SheetState, pick: ControlPick): ActionResult {
    const limit = this.store.view()?.creatureOwner.limits.summon ?? 1;
    return takeControl(state, pick, limit, newEffectId());
  }

  private async yes(id: number, request: ControlRequest): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.problem.set(null);
    try {
      const pick = await this.pick(request);
      // The question may have been answered, or the character changed, meanwhile.
      if (!pick || !this.open().some((q) => q.id === id)) return;
      const problem = this.store.apply(this.result(this.store.state()!, pick));
      this.problem.set(problem);
      if (!problem) this.close(id);
    } finally {
      this.busy = false;
    }
  }

  private close(id: number): void {
    this.open.update((list) => list.filter((q) => q.id !== id));
    this.problem.set(null);
  }
}
