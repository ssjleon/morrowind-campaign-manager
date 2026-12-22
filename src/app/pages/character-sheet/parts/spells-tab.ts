import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatParts } from '../../../rules/roll-parts';
import { schoolClass, spellFacts } from '../../../shared/spell-row/spell-facts';
import { SpellRow } from '../../../shared/spell-row/spell-row';
import { castFree, castSpell, restorePool } from '../logic/actions';
import { SpellView } from '../logic/derive';
import {
  emptySpellListFilters,
  SpellListFilters,
  spellListOptions,
  spellListPage,
} from '../logic/spell-list';
import { gainsOfSpells, withCastGains } from '../logic/spell-effects';
import { damageLabel } from '../logic/spell-text';
import { InventoryActions } from '../inventory-actions';
import { refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

export { damageLabel };

/**
 * The known spells, searchable and filtered by school, level and "Castable now", 10 per
 * page, grouped by school (a heading underlined in the school's colour), one
 * `app-spell-row` each: name, cost and Cast, then level, cast time, duration, hit bonus or
 * save DC and damage. Cast pays the magicka, then offers the hit roll or the damage.
 */
@Component({
  selector: 'app-spells-tab',
  imports: [RollButton, RouterLink, SpellRow],
  template: `
    @if (!store.readOnly()) {
      <p class="spellbook">
        <a
          class="small"
          routerLink="/spellbook"
          [queryParams]="{ character: store.character()!.id }"
          >Spellbook</a
        >
        <span class="hint">Buy or add spells</span>
      </p>
    }
    @if (store.view()!.spells.length) {
      <form class="filters" role="search" (submit)="$event.preventDefault()">
        <div class="field search">
          <label for="known-spell-search">Search</label>
          <input
            id="known-spell-search"
            type="search"
            placeholder="Spell name"
            [value]="filters().search"
            (input)="update({ search: $any($event.target).value })"
          />
        </div>
        <div class="field">
          <label for="known-spell-school">School</label>
          <select
            id="known-spell-school"
            [value]="filters().school"
            (change)="update({ school: $any($event.target).value })"
          >
            <option value="">All</option>
            @for (school of options().schools; track school) {
              <option [value]="school">{{ school }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="known-spell-level">Level</label>
          <select
            id="known-spell-level"
            [value]="filters().level"
            (change)="update({ level: $any($event.target).value })"
          >
            <option value="">All</option>
            @for (level of options().levels; track level) {
              <option [value]="level">{{ level }}</option>
            }
          </select>
        </div>
        <label class="check">
          <input
            type="checkbox"
            [checked]="filters().castable"
            (change)="update({ castable: $any($event.target).checked })"
          />
          Castable now
        </label>
      </form>
      <div class="summary">
        <p class="count" role="status">
          {{ list().total }} spell{{ list().total === 1 ? '' : 's' }}
        </p>
        <button type="button" class="small" (click)="clear()">Clear filters</button>
      </div>
      @for (section of list().sections; track section.school) {
        <h3 class="school" [class]="schoolClass(section.school!)">
          {{ section.school }}
          @if (section.continued) {
            <span class="continued">(continued)</span>
          }
        </h3>
        <ul class="list">
          @for (s of section.spells; track s.spell.id) {
            <li app-spell-row [spell]="s.spell" [facts]="facts(s)">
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
              @if (costText(s); as text) {
                <p status class="note">{{ text }}</p>
              }
              @if (s.overcharge && !s.castProblem) {
                <p status class="note">
                  Overcharge: +{{ s.overcharge.extraCost }} magicka
                  <app-roll-button
                    variant="action"
                    text="Cast overcharged"
                    [label]="'Cast ' + s.spell.name + ' overcharged'"
                    [run]="overchargeRun(s)"
                  />
                </p>
              }
              @if (s.mastery === 'free') {
                <p status class="note mastery">Spell Mastery: costs you no magicka</p>
              }
              @if (s.freeCast; as free) {
                <p status class="note mastery">
                  Spell Mastery: free once per short rest
                  <app-roll-button
                    variant="action"
                    text="Cast free"
                    [label]="'Cast ' + s.spell.name + ' without magicka'"
                    [blocked]="free.available ? null : free.problem"
                    [run]="castFreeRun(s)"
                  />
                </p>
              }
              @if (s.known.source === 'bought') {
                <p class="note">Bought for {{ s.known.pricePaid ?? '?' }} gold</p>
              } @else if (s.known.source === 'added') {
                <p class="note">Added (free)</p>
              }
            </li>
          }
        </ul>
      } @empty {
        <p class="empty">No spells match. Try fewer filters.</p>
      }
      @if (list().page.pages > 1) {
        <nav class="pager" aria-label="Spell pages">
          <button type="button" class="small" [disabled]="list().page.page === 0" (click)="go(-1)">
            Prev
          </button>
          <span>Page {{ list().page.page + 1 }} of {{ list().page.pages }}</span>
          <button
            type="button"
            class="small"
            [disabled]="list().page.page >= list().page.pages - 1"
            (click)="go(1)"
          >
            Next
          </button>
        </nav>
      }
    } @else {
      @if (store.readOnly()) {
        <p class="empty">No spells known yet.</p>
      } @else {
        <p class="empty">You don't know any spells yet. Learn them in the Spellbook.</p>
      }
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
      &:disabled {
        opacity: 0.5;
      }
      display: inline-flex;
      align-items: center;
      text-decoration: none;
    }
    .hint {
      @include muted-small;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-end;
    }
    .field {
      display: grid;
      gap: 0.125rem;
      font-size: $font-size-small;
    }
    .search {
      flex: 1 1 10rem;
    }
    .check {
      display: flex;
      gap: $space-1;
      align-items: center;
      min-height: 2.25rem;
      font-size: $font-size-small;
    }
    .summary,
    .pager {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
      margin: $space-2 0;
    }
    .count {
      @include muted-small;
      margin: 0;
    }
    .continued {
      @include muted-small;
    }
    .school {
      @include school-heading;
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
    .mastery {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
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
  private readonly actions = inject(InventoryActions);
  protected readonly schoolClass = schoolClass;

  /** Level, cast time, duration, the caster's hit bonus or save DC, damage. */
  protected facts(s: SpellView): string[] {
    return spellFacts(s.spell, s.damage.map(damageLabel), {
      hitBonus: s.hitBonus,
      saveDC: s.saveDC,
    });
  }

  private readonly schoolOrder = computed(() =>
    this.store.data()!.spells.schools.map((s) => s.name),
  );
  protected readonly filters = signal<SpellListFilters>(emptySpellListFilters());
  private readonly pageIndex = signal(0);

  protected readonly options = computed(() =>
    spellListOptions(this.store.view()!.spells, this.schoolOrder()),
  );
  /** Schools in the Spellbook's order, spells by level then name, 10 per page. */
  protected readonly list = computed(() =>
    spellListPage(this.store.view()!.spells, this.filters(), this.schoolOrder(), this.pageIndex()),
  );

  protected update(change: Partial<SpellListFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
    this.pageIndex.set(0);
  }

  protected clear(): void {
    this.update(emptySpellListFilters());
  }

  protected go(step: number): void {
    this.pageIndex.set(this.list().page.page + step);
  }

  protected cast(s: SpellView) {
    return () => this.castNow(s, 'normal');
  }

  protected castFreeRun(s: SpellView) {
    return () => this.castNow(s, 'free');
  }

  protected overchargeRun(s: SpellView) {
    return () => this.castNow(s, 'overcharge');
  }

  /** "Costs you 4 magicka (Magicka 5, Efficient Casting -1)" when a feature changes it. */
  protected costText(s: SpellView): string | null {
    if (s.costParts.length < 2 || s.mastery === 'free') return null;
    return `Costs you ${s.cost} magicka (${formatParts(s.costParts)})`;
  }

  private async castNow(
    s: SpellView,
    mode: 'normal' | 'free' | 'overcharge',
  ): Promise<RollOutcome | null> {
    const title = `Cast ${s.spell.name}`;
    const overcharged = mode === 'overcharge';
    // What the spell puts on its caster (Feather, bound equipment); Overcharge and Binder
    // change how long it lasts.
    const gains = gainsOfSpells([s.spell], undefined, s.durationTimes * (overcharged ? 2 : 1));
    if (!s.castProblem) {
      const check = await this.actions.checkGains(gains);
      if (check === 'cancelled') return null;
      if (check) return refusal(title, check);
    }
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return refusal(title, 'The sheet is still loading');
    // Use the latest numbers, not the ones the button was drawn with.
    const current = view.spells.find((v) => v.spell.id === s.spell.id) ?? s;
    const result = withCastGains(
      mode === 'free' ? castFree(state, current) : castSpell(state, view, current, overcharged),
      gains,
      this.roller.effectTools,
    );
    const problem = this.store.apply(result);
    if (problem || !('log' in result)) return refusal(title, problem ?? '');

    const followUps = this.roller.spellFollowUps(
      s.spell.name,
      current.hitParts,
      current.damage,
      current.critMin,
      overcharged && current.damage.length > 0,
      current.sneakAttack
        ? [{ label: current.sneakAttack.label, formula: current.sneakAttack.formula, onHit: true }]
        : [],
    );
    if (current.healing) {
      const healing = current.healing;
      followUps.push({
        label: `Roll healing: ${healing.text}`,
        run: () =>
          this.roller.rollHealing(s.spell.name, healing.formula, healing.maxDice, (amount) =>
            this.store.apply(
              restorePool(this.store.state()!, this.store.view()!, 'health', amount),
            ),
          ),
      });
    }
    const notes = [
      current.saveDCParts
        ? `Targets make a ${s.spell.save} save against DC ${current.saveDC} (${formatParts(current.saveDCParts)}).`
        : null,
      overcharged && !current.damage.length
        ? 'Overcharge: double the duration or +2 to the save DC (your choice; say which).'
        : null,
      ...current.notes,
    ].filter(Boolean);
    return {
      title,
      total: null,
      detail: result.log.text,
      critical: false,
      autoMiss: false,
      note: notes.length ? notes.join(' ') : null,
      followUps,
    };
  }
}
