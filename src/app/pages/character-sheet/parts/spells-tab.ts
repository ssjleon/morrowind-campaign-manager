import { Component, computed, inject } from '@angular/core';
import { SpellDamage } from '../../../models';
import { formatBonus, formatParts } from '../../../rules/roll-parts';
import { castSpell } from '../logic/actions';
import { SpellDamageView, SpellView } from '../logic/derive';
import { DamageOption, FollowUp, refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { RollButton } from './roll-button';

const DAMAGE_TYPE: Record<SpellDamage['type'], string> = {
  fire: 'fire',
  frost: 'frost',
  shock: 'shock',
  poison: 'poison',
  health: 'health',
  magic: 'magic',
  fatigue: 'fatigue',
  magicka: 'magicka',
  damageAttribute: 'attribute damage',
  drainAttribute: 'attribute drain',
};

/** "1d12 fire", "1d4 Strength drain", plus the spell's own note. */
export function damageLabel(d: SpellDamageView): string {
  const type =
    d.damage.attribute &&
    (d.damage.type === 'damageAttribute' || d.damage.type === 'drainAttribute')
      ? `${d.damage.attribute} ${d.damage.type === 'damageAttribute' ? 'damage' : 'drain'}`
      : DAMAGE_TYPE[d.damage.type];
  return [d.text, type, d.damage.note ? `(${d.damage.note})` : ''].filter(Boolean).join(' ');
}

/**
 * The known spells grouped by school, with cost, hit bonus, save DC and damage. Cast pays
 * the magicka, then offers the hit roll or the damage.
 */
@Component({
  selector: 'app-spells-tab',
  imports: [RollButton],
  template: `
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
                }
              </details>
            </li>
          }
        </ul>
      }
    } @else {
      <p class="empty">You don't know any spells.</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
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
  private readonly store = inject(SheetStore);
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

    const options = current.damage.map((d): DamageOption => ({
      label: damageLabel(d),
      formula: d.formula,
      onHit: d.damage.when === 'hit',
    }));
    let followUps: FollowUp[];
    if (current.hitParts) {
      followUps = [
        this.roller.hitFollowUp({
          title: `${s.spell.name} attack`,
          parts: current.hitParts,
          hit: true,
          damage: options.filter((o) => o.onHit),
        }),
      ];
    } else {
      followUps = options.map((o) => ({
        label: `Roll damage: ${o.label}`,
        run: () => this.roller.rollDamage(s.spell.name, o),
      }));
    }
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
