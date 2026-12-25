import { afflictionLabel } from '../logic/affliction-badges';
import { Component, computed, inject, signal } from '@angular/core';
import { AddedDefense, ConditionId } from '../../../models';
import { DAMAGE_TYPES, DamageType, damageTypeLabel, DefenseKind } from '../../../rules/defenses';
import {
  ActionResult,
  addCondition,
  addDefense,
  defenseName,
  DURATION_MAX,
  EFFECT_SOURCE_MAX,
  removeCondition,
  removeDefense,
} from '../logic/actions';
import { ConditionView } from '../logic/derive';
import { SheetStore } from '../sheet-store';
import { DiseaseList } from './disease-list';
import { WornEnchantments } from './worn-enchantments';

const CAUSE: Record<ConditionView['source'], string> = {
  player: '',
  fatigue: 'from Fatigue 0',
  health: 'from Health 0',
  item: '',
};

const DEFENSE_GROUPS: { kind: DefenseKind; label: string }[] = [
  { kind: 'weakness', label: 'Weakness to' },
  { kind: 'resistance', label: 'Resistance to' },
  { kind: 'immunity', label: 'Immunity to' },
];

const DEFENSE_TEXT: Record<DefenseKind, string> = {
  weakness: 'You take double damage of this type; a second weakness makes it triple.',
  resistance: 'You take half damage of this type, rounded down. It cancels one weakness.',
  immunity: 'You take no damage of this type, whatever else applies.',
};
const RESIST_TEXT = ' From a Resist effect: immunity when you are already resistant.';

/** One badge: a condition (the player's or an automatic one) or an added defense. */
interface Badge {
  key: string;
  name: string;
  /** "Paralyze poison · 10 rounds", or what causes an automatic condition. */
  label: string;
  text: string;
  /** Automatic conditions end with their cause: no remove button. */
  remove: (() => ActionResult) | null;
}

let nextId = 0;

/**
 * Effects & Afflictions: conditions (Basic Rules, Conditions), weaknesses, resistances and
 * immunities the player puts on the character, each with an optional source and duration
 * (text only, never counted), plus the conditions that come with Fatigue 0 and Health 0. A
 * badge opens its text. Diseases have their own list (DiseaseList); the player removes it when it is over (rests don't).
 */
@Component({
  selector: 'app-afflictions-panel',
  imports: [DiseaseList, WornEnchantments],
  template: `
    @if (badges().length) {
      <ul class="badges">
        @for (b of badges(); track b.key) {
          <li class="badge" [class.auto]="!b.remove">
            <button
              type="button"
              class="name"
              [title]="b.text"
              [attr.aria-expanded]="open() === b.key"
              [attr.aria-controls]="id + '-text'"
              (click)="toggle(b.key)"
            >
              {{ b.name }}
              @if (b.label) {
                <span class="source">{{ b.label }}</span>
              }
            </button>
            @if (b.remove && !store.readOnly()) {
              <button type="button" class="remove" (click)="remove(b)">
                <span aria-hidden="true">×</span>
                <span class="visually-hidden">Remove {{ b.name }} {{ b.label }}</span>
              </button>
            }
          </li>
        }
      </ul>
    } @else if (!store.view()!.diseases.length) {
      <p class="empty">No effects or afflictions.</p>
    }
    <div [id]="id + '-text'">
      @if (opened(); as b) {
        <p class="text">
          <strong>{{ b.name }}:</strong> {{ b.text }}
        </p>
      }
    </div>
    <app-disease-list />
    <app-worn-enchantments />
    @if (!store.readOnly()) {
      <form class="add" (submit)="$event.preventDefault(); add()">
        <label>
          <span>Effect</span>
          <select [value]="picked()" (change)="picked.set($any($event.target).value)">
            <option value="">Pick an effect</option>
            <optgroup label="Conditions">
              @for (r of conditions(); track r.id) {
                <option [value]="'condition:' + r.id">{{ r.name }}</option>
              }
            </optgroup>
            @for (g of groups; track g.kind) {
              <optgroup [label]="g.label">
                @for (t of types; track t) {
                  <option [value]="g.kind + ':' + t">{{ g.label }} {{ typeLabel(t) }}</option>
                }
              </optgroup>
            }
          </select>
        </label>
        <label>
          <span>Source (optional)</span>
          <input
            type="text"
            placeholder="Weakness to Fire spell"
            [maxLength]="sourceMax"
            [value]="source()"
            (input)="source.set($any($event.target).value)"
          />
        </label>
        <label>
          <span>Duration (optional)</span>
          <input
            type="text"
            placeholder="10 rounds"
            [maxLength]="durationMax"
            [value]="duration()"
            (input)="duration.set($any($event.target).value)"
          />
        </label>
        @if (picked().startsWith('resistance:')) {
          <label class="check">
            <input
              type="checkbox"
              [checked]="resistEffect()"
              (change)="resistEffect.set($any($event.target).checked)"
            />
            From a Resist spell or potion (immunity if already resistant)
          </label>
        }
        <button type="submit" class="small" [disabled]="!picked()">Add</button>
      </form>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .badges {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin-bottom: $space-2;
    }
    .badge {
      display: flex;
      align-items: center;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
    }
    .badge.auto {
      border-style: dashed;
    }
    .name,
    .remove {
      min-height: $touch-target-compact;
      border: 0;
      background: none;
      color: $color-text;
      font: inherit;
      cursor: pointer;
      &:hover {
        color: $color-heading;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .name {
      padding: 0 $space-2;
      text-align: left;
      overflow-wrap: anywhere;
    }
    .remove {
      min-width: $touch-target-compact;
      font-size: 1.25rem;
    }
    .source,
    .empty,
    .add span {
      @include muted-small;
    }
    .text {
      margin: 0 0 $space-2;
      font-size: $font-size-small;
    }
    .empty {
      margin: 0 0 $space-2;
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: end;
      label {
        display: grid;
        flex: 1 1 9rem;
        min-width: 0;
      }
      .check {
        display: flex;
        flex-basis: 100%;
        gap: $space-2;
        align-items: center;
        font-size: $font-size-small;
      }
      select,
      input[type='text'] {
        width: 100%;
        min-height: $touch-target-compact;
      }
    }
    .small {
      @include small-button;
    }
  `,
})
export class AfflictionsPanel {
  protected readonly store = inject(SheetStore);
  private readonly view = computed(() => this.store.view()!);
  protected readonly id = `afflictions-${nextId++}`;
  protected readonly groups = DEFENSE_GROUPS;
  protected readonly types = DAMAGE_TYPES;
  protected readonly typeLabel = damageTypeLabel;
  protected readonly sourceMax = EFFECT_SOURCE_MAX;
  protected readonly durationMax = DURATION_MAX;

  protected readonly open = signal<string | null>(null);
  /** "condition:blinded", "weakness:fire"... or '' for nothing. */
  protected readonly picked = signal('');
  protected readonly source = signal('');
  protected readonly duration = signal('');
  protected readonly resistEffect = signal(true);
  protected readonly problem = signal<string | null>(null);

  protected readonly badges = computed((): Badge[] => [
    ...this.view().conditions.map((c) => ({
      key: `condition:${c.id}`,
      name: c.name,
      label: CAUSE[c.source] || afflictionLabel(c.from, c.duration),
      text: c.text,
      remove:
        c.source === 'player'
          ? () => removeCondition(this.store.state()!, this.view(), c.id)
          : null,
    })),
    ...(this.store.state()?.addedDefenses ?? []).map((d: AddedDefense) => ({
      key: d.id,
      name: defenseName(d),
      label: afflictionLabel(d.source, d.duration),
      text: DEFENSE_TEXT[d.defense] + (d.resistEffect ? RESIST_TEXT : ''),
      remove: () => removeDefense(this.store.state()!, d.id),
    })),
  ]);
  protected readonly opened = computed(() => this.badges().find((b) => b.key === this.open()));

  /** Conditions not on the character yet (Collapsed only comes from Fatigue 0). */
  protected readonly conditions = computed(() => {
    const on = new Set(this.view().conditions.map((c) => c.id));
    return this.view().conditionRules.filter((r) => r.id !== 'collapsed' && !on.has(r.id));
  });

  protected toggle(key: string): void {
    this.open.update((current) => (current === key ? null : key));
  }

  protected add(): void {
    const state = this.store.state();
    const [kind, what] = this.picked().split(':');
    if (!what || !state) return;
    const label = { source: this.source(), duration: this.duration() };
    const result =
      kind === 'condition'
        ? addCondition(state, this.view(), what as ConditionId, label)
        : addDefense(
            state,
            {
              id: crypto.randomUUID(),
              defense: kind as DefenseKind,
              type: what as DamageType,
              resistEffect: this.resistEffect(),
            },
            label,
          );
    const problem = this.store.apply(result);
    this.problem.set(problem);
    if (problem) return;
    this.picked.set('');
    this.source.set('');
    this.duration.set('');
    this.resistEffect.set(true);
  }

  protected remove(badge: Badge): void {
    if (!badge.remove || !this.store.state()) return;
    this.problem.set(this.store.apply(badge.remove()));
    if (this.open() === badge.key) this.open.set(null);
  }
}

export { afflictionLabel };
