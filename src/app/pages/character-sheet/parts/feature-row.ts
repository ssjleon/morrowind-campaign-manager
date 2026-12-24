import { Component, computed, inject, input, signal } from '@angular/core';
import { FeatureAction } from '../../../models';
import { featureColor } from '../../../shared/class-color';
import { FeatureRunner } from '../feature-runner';
import { FeatureView } from '../logic/derive';
import { inputNeeded, techniquesOf } from '../logic/feature-actions';
import { RollOutcome } from '../roller';
import { SheetStore } from '../sheet-store';
import { DcTip } from './dc-tip';
import { LaterDamage } from './later-damage';
import { RollButton } from './roll-button';

const ACTION_TEXT: Record<FeatureAction, string> = {
  action: 'Action',
  bonus: 'Bonus action',
  reaction: 'Reaction',
  free: 'Free',
  shortRest: 'During a short rest',
};

let nextId = 0;

/**
 * One power, toggle or reaction: its uses, cost and action, the inputs a use needs (an
 * amount, an attribute, hit dice, a spell), and Use / Turn on / End. The result shows in the
 * roll popover. `compact` hides the text (the Powers panel next to Resources).
 */
@Component({
  selector: 'app-feature-row',
  imports: [DcTip, LaterDamage, RollButton],
  template: `
    @let f = feature();
    <div class="row">
      <span class="name" [class]="color()">{{ f.name }}</span>
      @if (f.on) {
        <span class="badge">On{{ f.choice ? ': ' + choiceName(f.choice) : '' }}</span>
      }
      @if (f.uses; as uses) {
        <span class="muted"
          >{{ uses.left }} / {{ uses.max }} left ·
          {{ uses.reset === 'short' ? 'short rest' : 'long rest' }}</span
        >
      }
    </div>
    @if (facts(); as text) {
      <p class="muted">{{ text }}</p>
    }
    @if (!compact()) {
      @if (f.trigger) {
        <p class="muted">Trigger: {{ f.trigger }}</p>
      }
      <p class="text">{{ f.text }}</p>
    }
    @for (dc of f.dcs; track dc.label) {
      <p class="muted"><app-dc-tip [dc]="dc" /></p>
    }
    @if (!compact()) {
      <app-later-damage [damage]="f.laterDamage" />
    }
    @if (!f.automated) {
      <p class="muted">Counted here; apply its effect by hand.</p>
    }
    @if (!store.readOnly()) {
      <div class="controls">
        @if (!f.on) {
          @for (need of needs(); track need) {
            @switch (need) {
              @case ('amount') {
                <label [for]="id + '-amount'">Amount</label>
                <input
                  [id]="id + '-amount'"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="number"
                  [value]="amount()"
                  (input)="amount.set(+$any($event.target).value)"
                />
              }
              @case ('hitDice') {
                <label [for]="id + '-dice'">Hit dice</label>
                <select [id]="id + '-dice'" (change)="dice.set(+$any($event.target).value)">
                  @for (n of diceCounts(); track n) {
                    <option [value]="n" [selected]="n === dice()">{{ n }}</option>
                  }
                </select>
              }
              @case ('technique') {
                <label [for]="id + '-technique'">Technique</label>
                <select
                  [id]="id + '-technique'"
                  (change)="technique.set($any($event.target).value)"
                >
                  @for (t of techniques(); track t.label) {
                    <option [value]="t.label" [selected]="t.label === techniqueLabel()">
                      {{ t.label }} ({{ t.fatigue }} fatigue)
                    </option>
                  }
                </select>
              }
              @case ('spell') {
                <label [for]="id + '-spell'">Spell</label>
                <select [id]="id + '-spell'" (change)="spell.set($any($event.target).value)">
                  @for (s of f.freeCastSpells; track s.id) {
                    <option [value]="s.id" [selected]="s.id === spellId()">{{ s.name }}</option>
                  }
                </select>
              }
            }
          }
          @if (f.choiceKind === 'attribute') {
            <label [for]="id + '-attr'">Attribute</label>
            <select [id]="id + '-attr'" (change)="choice.set($any($event.target).value)">
              @for (a of attributes(); track a.id) {
                <option [value]="a.id" [selected]="a.id === choiceId()">{{ a.name }}</option>
              }
            </select>
          }
          <app-roll-button
            variant="action"
            [text]="f.kind === 'toggle' ? 'Turn on' : 'Use'"
            [label]="f.name"
            [blocked]="f.problem"
            [run]="use"
          />
        } @else {
          @for (b of f.rollButtons; track b.label) {
            <app-roll-button [text]="b.dice" [label]="f.name + ': ' + b.label" [run]="rollFor(b)" />
          }
          <button type="button" class="small" (click)="end()">
            End<span class="visually-hidden"> {{ f.name }}</span>
          </button>
        }
      </div>
    }
    @if (problem(); as text) {
      <p class="field-error" role="alert">{{ text }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    :host {
      display: block;
    }
    .row,
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .controls {
      margin-top: $space-1;
    }
    .name {
      flex: 1;
      color: $color-heading;
      @include class-color;
    }
    .badge {
      @include muted-small;
      color: $color-heading;
      border: 1px solid $color-brass-dark;
      padding: 0 $space-1;
    }
    .muted {
      @include muted-small;
      margin: $space-1 0 0;
    }
    .row .muted {
      margin: 0;
    }
    .text {
      margin: $space-1 0 0;
      white-space: pre-line;
    }
    .number {
      width: 5rem;
    }
    .small {
      @include small-button;
    }
  `,
})
export class FeatureRow {
  readonly feature = input.required<FeatureView>();
  readonly compact = input(false);

  protected readonly store = inject(SheetStore);
  private readonly runner = inject(FeatureRunner);
  protected readonly id = `feature-${nextId++}`;

  /** Class features are in the class's colour, race and birthsign ones aren't. */
  protected readonly color = computed(() =>
    featureColor(this.feature(), this.store.view()?.cls.id),
  );
  protected readonly amount = signal(0);
  protected readonly dice = signal(1);
  protected readonly spell = signal<string | null>(null);
  protected readonly choice = signal<string | null>(null);
  protected readonly technique = signal<string | null>(null);
  protected readonly techniques = computed(() => techniquesOf(this.feature()));
  protected readonly techniqueLabel = computed(
    () => this.technique() ?? this.techniques()[0]?.label ?? null,
  );
  protected readonly problem = signal<string | null>(null);

  protected readonly needs = computed(() => inputNeeded(this.feature()));
  protected readonly attributes = computed(() => this.store.view()?.attributes ?? []);
  protected readonly diceCounts = computed(() => {
    const available = this.store.view()?.hitDice.available ?? 0;
    return Array.from({ length: Math.max(1, available) }, (_, i) => i + 1);
  });
  protected readonly spellId = computed(
    () => this.spell() ?? this.feature().freeCastSpells[0]?.id ?? null,
  );
  protected readonly choiceId = computed(() => this.choice() ?? this.attributes()[0]?.id ?? null);

  /** "Bonus action · 3 fatigue · lasts 1 minute". */
  protected readonly facts = computed(() => {
    const f = this.feature();
    const parts: string[] = [];
    if (f.action) parts.push(ACTION_TEXT[f.action]);
    if (f.cost.fatigue) parts.push(`${f.cost.fatigue} fatigue`);
    if (f.cost.magicka) parts.push(`${f.cost.magicka} magicka`);
    if (f.duration) parts.push(`lasts ${f.duration}`);
    return parts.join(' · ');
  });

  protected choiceName(choice: string): string {
    return this.attributes().find((a) => a.id === choice)?.name ?? choice;
  }

  protected readonly use = (): RollOutcome | Promise<RollOutcome | null> => {
    const needs = this.needs();
    const f = this.feature();
    return this.runner.use(f, {
      amount: needs.includes('amount') ? this.amount() : undefined,
      hitDice: needs.includes('hitDice') ? this.runner.rollHitDice(this.dice()) : undefined,
      spellId: needs.includes('spell') ? (this.spellId() ?? undefined) : undefined,
      choice: f.choiceKind
        ? (this.choiceId() ?? undefined)
        : needs.includes('technique')
          ? (this.techniqueLabel() ?? undefined)
          : undefined,
    });
  };

  protected rollFor(button: { label: string; dice: string }): () => RollOutcome {
    return () => this.runner.rollButton(this.feature(), button);
  }

  protected end(): void {
    this.problem.set(this.runner.end(this.feature()));
  }
}
