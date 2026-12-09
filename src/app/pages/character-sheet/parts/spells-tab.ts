import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatBonus, formatParts } from '../../../rules/roll-parts';
import { castSpell } from '../logic/actions';
import { SpellView } from '../logic/derive';
import { damageLabel } from '../logic/spell-text';
import { refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

export { damageLabel };

/**
 * The known spells grouped by school, with cost, hit bonus, save DC and damage. Cast pays
 * the magicka, then offers the hit roll or the damage.
 */
@Component({
  selector: 'app-spells-tab',
  imports: [RollButton, RouterLink],
  template: `
    <p class="spellbook">
      <a class="small" routerLink="/spellbook" [queryParams]="{ character: store.character()!.id }"
        >Spellbook</a
      >
      <span class="hint">Buy or add spells</span>
    </p>
    @if (groups().length) {
      @for (group of groups(); track group.school) {
        <h3 class="school">{{ group.school }}</h3>
        <ul class="list">
          @for (s of group.spells; track s.spell.id) {
            <li class="spell">
              <div class="row">
                <span class="name">{{ s.spell.name }}</span>
                <span class="cost">{{ s.spell.magicka }} magicka</span>
                <app-roll-button
                  variant="action"
                  text="Cast"
                  [label]="'Cast ' + s.spell.name"
                  [blocked]="s.castProblem"
                  [run]="cast(s)"
                />
              </div>
              <p class="facts">
                {{ s.spell.level }} · {{ s.spell.castTime }}
                @if (s.hitBonus !== null) {
                  · Hit {{ bonus(s.hitBonus) }}
                }
                @if (s.saveDC !== null) {
                  · {{ s.spell.save }} save DC {{ s.saveDC }}
                }
                @for (d of s.damage; track $index) {
                  · {{ label(d) }}
                }
                @if (s.spell.durationTurns) {
                  · {{ s.spell.durationTurns }} rounds
                }
              </p>
              @if (s.castProblem) {
                <p class="problem">{{ s.castProblem }}</p>
              }
              <details>
                <summary>Description</summary>
                <p>{{ s.spell.description }}</p>
                @if (s.known.source === 'bought') {
                  <p class="facts">Bought for {{ s.known.pricePaid ?? '?' }} gold</p>
                } @else if (s.known.source === 'added') {
                  <p class="facts">Added (free)</p>
                }
              </details>
            </li>
          }
        </ul>
      }
    } @else {
      <p class="empty">You don't know any spells yet. Learn them in the Spellbook.</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .spellbook {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
      margin: 0 0 $space-2;
    }
    .small {
      @include small-button;
      display: inline-flex;
      align-items: center;
      text-decoration: none;
    }
    .hint {
      @include muted-small;
    }
    .school {
      @include group-heading;
      &:first-child {
        margin-top: 0;
      }
    }
    .list {
      @include plain-list;
    }
    .spell {
      padding: $space-2 0;
    }
    .spell + .spell {
      border-top: 1px solid $color-brass-dark;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .name {
      flex: 1;
      color: $color-heading;
    }
    .cost,
    .facts,
    .empty {
      @include muted-small;
    }
    .facts,
    .problem {
      margin: $space-1 0;
    }
    .problem {
      font-size: $font-size-small;
      color: $color-error-text;
    }
    summary {
      cursor: pointer;
      font-size: $font-size-small;
    }
    details p {
      margin: $space-1 0;
    }
  `,
})
export class SpellsTab {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly bonus = formatBonus;
  protected readonly label = damageLabel;

  /** Schools in the Spellbook's order, spells by level then name. */
  protected readonly groups = computed(() => {
    const view = this.store.view()!;
    const schools = this.store.data()!.spells.schools.map((s) => s.name);
    return schools
      .map((school) => ({
        school,
        spells: view.spells
          .filter((s) => s.spell.school === school)
          .sort(
            (a, b) =>
              a.spell.levelRank - b.spell.levelRank || a.spell.name.localeCompare(b.spell.name),
          ),
      }))
      .filter((g) => g.spells.length);
  });

  protected cast(s: SpellView) {
    return () => this.castNow(s);
  }

  private castNow(s: SpellView): RollOutcome {
    const title = `Cast ${s.spell.name}`;
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return refusal(title, 'The sheet is still loading');
    // Use the latest numbers, not the ones the button was drawn with.
    const current = view.spells.find((v) => v.spell.id === s.spell.id) ?? s;
    const result = castSpell(state, view, current);
    const problem = this.store.apply(result);
    if (problem || !('log' in result)) return refusal(title, problem ?? '');

    const followUps = this.roller.spellFollowUps(s.spell.name, current.hitParts, current.damage);
    const dc = current.saveDCParts
      ? `Targets make a ${s.spell.save} save against DC ${current.saveDC} (${formatParts(current.saveDCParts)}).`
      : null;
    return {
      title,
      total: null,
      detail: result.log.text,
      critical: false,
      autoMiss: false,
      note: dc,
      followUps,
    };
  }
}
