import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatParts } from '../../../rules/roll-parts';
import { schoolClass, spellFacts } from '../../../shared/spell-row/spell-facts';
import { SpellRow } from '../../../shared/spell-row/spell-row';
import { castSpell } from '../logic/actions';
import { SpellView } from '../logic/derive';
import { damageLabel } from '../logic/spell-text';
import { refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

export { damageLabel };

/**
 * The known spells grouped by school (a heading underlined in the school's colour), one
 * `app-spell-row` each: name, cost and Cast, then level, cast time, duration, hit bonus or
 * save DC and damage. Cast pays the magicka, then offers the hit roll or the damage.
 */
@Component({
  selector: 'app-spells-tab',
  imports: [RollButton, RouterLink, SpellRow],
  template: `
    <p class="spellbook">
      <a class="small" routerLink="/spellbook" [queryParams]="{ character: store.character()!.id }"
        >Spellbook</a
      >
      <span class="hint">Buy or add spells</span>
    </p>
    @if (groups().length) {
      @for (group of groups(); track group.school) {
        <h3 class="school" [class]="schoolClass(group.school)">{{ group.school }}</h3>
        <ul class="list">
          @for (s of group.spells; track s.spell.id) {
            <li app-spell-row [spell]="s.spell" [facts]="s.facts">
              <app-roll-button
                actions
                variant="action"
                text="Cast"
                [label]="'Cast ' + s.spell.name"
                [blocked]="s.castProblem"
                [run]="cast(s)"
              />
              @if (s.castProblem) {
                <p status class="problem">{{ s.castProblem }}</p>
              }
              @if (s.known.source === 'bought') {
                <p class="note">Bought for {{ s.known.pricePaid ?? '?' }} gold</p>
              } @else if (s.known.source === 'added') {
                <p class="note">Added (free)</p>
              }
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
      @include school-heading;
      &:first-of-type {
        margin-top: 0;
      }
    }
    .list {
      @include spell-list;
    }
    .note,
    .empty {
      @include muted-small;
    }
    .note {
      margin: $space-1 0;
    }
    .problem {
      margin: $space-1 0 0;
      font-size: $font-size-small;
      color: $color-error-text;
    }
  `,
})
export class SpellsTab {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  protected readonly schoolClass = schoolClass;

  /** Level, cast time, duration, the caster's hit bonus or save DC, damage. */
  private facts(s: SpellView): string[] {
    return spellFacts(s.spell, s.damage.map(damageLabel), {
      hitBonus: s.hitBonus,
      saveDC: s.saveDC,
    });
  }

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
          )
          .map((s) => ({ ...s, facts: this.facts(s) })),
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
