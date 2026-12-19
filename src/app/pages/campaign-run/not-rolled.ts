import { Component, computed, inject, signal } from '@angular/core';
import { initiativeProblem } from '../../campaigns/encounter-actions';
import { NotRolled } from '../../campaigns/initiative-order';
import { INITIATIVE_MAX, INITIATIVE_MIN } from '../../models';
import { PartyWatch } from '../campaign/party-watch';
import { EncounterStore } from './encounter-store';

/**
 * Party members not in the order yet ("not rolled yet"). Players can add themselves from
 * their sheets; for those who rolled at the table the DM types the number here (it then
 * counts as set by the DM).
 */
@Component({
  selector: 'app-not-rolled',
  template: `
    @let list = rows();
    @if (list.length) {
      <ul class="list">
        @for (m of list; track m.characterId) {
          <li class="member">
            <form class="line" novalidate (submit)="$event.preventDefault(); add(m)">
              <label class="who" [for]="'nr-' + m.characterId">
                <span class="name">{{ m.name }}</span>
                <span class="sub">{{ m.playerName }} · not rolled yet</span>
              </label>
              <input
                [id]="'nr-' + m.characterId"
                type="number"
                inputmode="numeric"
                [min]="min"
                [max]="max"
                step="1"
                placeholder="Number"
                [value]="drafts()[m.characterId] ?? ''"
                (input)="setDraft(m.characterId, $any($event.target).value)"
              />
              <button type="submit" class="small" [disabled]="!!store.busy() || !m.canAdd">
                Add<span class="visually-hidden"> {{ m.name }}</span>
              </button>
            </form>
            @if (problems()[m.characterId]; as p) {
              <p class="problem" role="alert">{{ p }}</p>
            }
          </li>
        }
      </ul>
    } @else {
      <p class="empty">Everyone in the party is in the order.</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    :host {
      display: block;
    }
    .list {
      @include plain-list;
    }
    .member + .member {
      border-top: 1px solid $color-brass-dark;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      padding: $space-2 0;
    }
    .who {
      display: flex;
      flex-direction: column;
      flex: 1 1 10rem;
      min-width: 0;
    }
    .name {
      font-family: $font-heading;
      overflow-wrap: anywhere;
    }
    .sub,
    .empty {
      @include muted-small;
    }
    .empty {
      margin: 0;
      font-style: italic;
    }
    input {
      width: 6.5rem;
    }
    .small {
      @include small-button;
    }
    .problem {
      margin: 0 0 $space-2;
      color: $color-error-text;
      font-size: $font-size-small;
    }
  `,
})
export class NotRolledPanel {
  protected readonly store = inject(EncounterStore);
  private readonly party = inject(PartyWatch);
  protected readonly min = INITIATIVE_MIN;
  protected readonly max = INITIATIVE_MAX;
  protected readonly drafts = signal<Record<string, string>>({});
  protected readonly problems = signal<Record<string, string | null>>({});

  /** The not-rolled members with their character's name (from the live party cards). */
  protected readonly rows = computed(() => {
    const cards = new Map(this.party.party().map((p) => [p.characterId, p.card]));
    return this.store.notRolled().map((m: NotRolled) => {
      const card = cards.get(m.characterId);
      const name = typeof card === 'object' ? card.name : null;
      return { ...m, name: name ?? `${m.playerName}'s character`, canAdd: name !== null };
    });
  });

  protected setDraft(id: string, value: string): void {
    this.drafts.update((d) => ({ ...d, [id]: value }));
  }

  protected async add(m: { playerId: string; characterId: string; name: string }): Promise<void> {
    const text = (this.drafts()[m.characterId] ?? '').trim();
    const value = text === '' ? null : Number(text);
    const problem = initiativeProblem(value);
    this.problems.update((p) => ({ ...p, [m.characterId]: problem }));
    if (problem) return;
    const ok = await this.store.setMemberNumber(
      { characterId: m.characterId, ownerId: m.playerId, name: m.name },
      value!,
    );
    if (ok) this.setDraft(m.characterId, '');
  }
}
