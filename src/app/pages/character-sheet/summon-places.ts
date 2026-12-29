import { inject, Injectable } from '@angular/core';
import { inSummonPlaces } from '../../rules/controlled';
import { mustReplace } from '../../rules/creatures';
import { nameList } from '../../rules/diseases';
import { CreatureEffect } from '../../models';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { SheetStore } from './sheet-store';

/**
 * The summon places (one, two with Twin Summons), which summons and commanded creatures share:
 * asks which ones a new creature replaces. Provided by the page.
 */
@Injectable()
export class SummonPlaces {
  private readonly store = inject(SheetStore);
  private readonly confirm = inject(ConfirmService);

  /** The effect ids that go when `names` come; [] when there is room, null when cancelled. */
  async ask(names: readonly string[]): Promise<string[] | null> {
    const limit = this.store.view()?.creatureOwner.limits.summon ?? 1;
    const active = inSummonPlaces(this.store.state()?.effects ?? []);
    const count = mustReplace(active.length, names.length, limit);
    if (!count) return [];
    const coming = nameList([...names]);
    if (count >= active.length) {
      const ok = await this.confirm.ask({
        title: `Replace ${nameList(active.map((c) => c.name))}?`,
        message: `There is no room for another one: ${this.goneText(active)} when ${coming} ${names.length > 1 ? 'come' : 'comes'}.`,
        confirmLabel: 'Replace',
      });
      return ok ? active.map((c) => c.id) : null;
    }
    const gone: string[] = [];
    while (gone.length < count) {
      const left = active.filter((c) => !gone.includes(c.id));
      const picked = await this.confirm.choose({
        title: `Which creature does ${coming} replace?`,
        message: 'There is no room for another one.',
        choices: left.map((c) => ({
          id: c.id,
          label: `${c.name}${c.duration ? ` (${c.duration})` : ''}`,
        })),
      });
      if (!picked) return null;
      gone.push(picked);
    }
    return gone;
  }

  private goneText(active: readonly CreatureEffect[]): string {
    const summons = active.filter((c) => c.kind === 'summon').map((c) => c.name);
    const commanded = active.filter((c) => c.kind === 'controlled').map((c) => c.name);
    return [
      ...(summons.length
        ? [`${nameList(summons)} ${summons.length > 1 ? 'disappear' : 'disappears'}`]
        : []),
      ...(commanded.length ? [`your control of ${nameList(commanded)} ends`] : []),
    ].join(' and ');
  }
}
