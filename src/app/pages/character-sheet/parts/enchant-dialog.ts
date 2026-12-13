import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CustomEnchantmentKind, EnchantedSpell, Spell } from '../../../models';
import { DiceExpression, parseDice } from '../../../rules/dice-expression';
import {
  BoundSpell,
  diceText,
  dieSizesUpTo,
  fullChoice,
  isParchment,
  KIND_LABEL,
  kindOptions,
  constantMinSoul,
  scaleBounds,
  spellFitProblem,
  suggestedName,
  MAX_NAME_LENGTH,
} from '../../../rules/enchanting';
import { formatBonus } from '../../../rules/roll-parts';
import { enchantPreview, EnchantInput } from '../logic/enchanting';
import { InventoryRow } from '../logic/items';

export interface EnchantDialogData {
  gemName: string;
  soul: number;
  /** Inventory rows that can be enchanted (unenchanted items, Blank Parchment). */
  rows: InventoryRow[];
  /** The spells the character knows (and, with Master Artificer, those on carried scrolls). */
  spells: Spell[];
  /** Spells offered from carried scrolls (Master Artificer, once per long rest). */
  scrollSpellIds?: string[];
  base: Pick<EnchantInput, 'gem' | 'gemDoc' | 'maker' | 'features'>;
  /** The Enchant check bonus (Int mod + Prof + fatigue + Artificer). */
  checkBonus: number;
}

/** What the player chose; the Enchant check is rolled after the dialog closes. */
export interface EnchantPlan {
  rowKey: string;
  kind: CustomEnchantmentKind;
  spells: EnchantedSpell[];
  name: string;
}

const STEPS = ['Item', 'Kind', 'Spells', 'Strength', 'Name', 'Enchant'] as const;

/** One dice field: how many dice and which die. */
interface DiceField {
  full: DiceExpression;
  chosen: DiceExpression;
}

function asDice(value: string | number | null): DiceExpression | null {
  if (typeof value !== 'string') return null;
  try {
    return parseDice(value);
  } catch {
    return null;
  }
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Enchanting an item or writing a scroll, step by step (Armory, Enchanting): item, kind,
 * spell(s), strength and duration (scaled down only), name, then the preview. Disabled
 * options say why. A CDK dialog: focus trapped, Escape cancels.
 */
@Component({
  selector: 'app-enchant-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); next()">
      <h2 id="enchant-title">Enchant with {{ data.gemName }} (soul {{ data.soul }})</h2>
      <p class="step" aria-live="polite">
        Step {{ step() + 1 }} of {{ steps.length }}: {{ steps[step()] }}
      </p>

      @switch (step()) {
        @case (0) {
          <fieldset>
            <legend>Item to enchant</legend>
            @for (r of data.rows; track r.key; let first = $first) {
              <label class="option">
                <input
                  type="radio"
                  name="enchant-item"
                  [checked]="r.key === rowKey()"
                  [attr.id]="first ? 'enchant-first' : null"
                  (change)="pickRow(r.key)"
                />
                <span>
                  {{ r.name }}{{ r.quantity > 1 ? ' x' + r.quantity : '' }}
                  <span class="muted">{{ capacityText(r) }}</span>
                </span>
              </label>
            }
          </fieldset>
        }
        @case (1) {
          <fieldset>
            <legend>Kind of enchantment</legend>
            @for (k of kinds(); track k.kind) {
              <label class="option" [class.off]="!k.ok">
                <input
                  type="radio"
                  name="enchant-kind"
                  [checked]="k.kind === kind()"
                  [disabled]="!k.ok"
                  [attr.aria-describedby]="k.reason ? 'kind-why-' + k.kind : null"
                  (change)="pickKind(k.kind)"
                />
                <span>
                  {{ kindLabel[k.kind] }}
                  @if (k.reason) {
                    <span class="muted" [id]="'kind-why-' + k.kind">{{ k.reason }}</span>
                  }
                </span>
              </label>
            }
          </fieldset>
        }
        @case (2) {
          <label class="field">
            Spell
            <select
              [value]="spellIds()[0] ?? ''"
              (change)="pickSpell(0, $any($event.target).value)"
            >
              <option value="">Pick a spell you know</option>
              @for (s of spellOptions(); track s.spell.id) {
                <option [value]="s.spell.id" [disabled]="!!s.problem">
                  {{ s.spell.name }} ({{ s.spell.level }}){{ s.fromScroll ? ', from your scroll' : ''
                  }}{{ s.problem ? ': ' + s.problem : '' }}
                </option>
              }
            </select>
          </label>
          <label class="field">
            Second spell (optional: +4 DC, both go off together, costs added)
            <select
              [value]="spellIds()[1] ?? ''"
              (change)="pickSpell(1, $any($event.target).value)"
            >
              <option value="">None</option>
              @for (s of spellOptions(); track s.spell.id) {
                @if (s.spell.id !== spellIds()[0]) {
                  <option [value]="s.spell.id" [disabled]="!!s.problem">
                    {{ s.spell.name }} ({{ s.spell.level }}){{
                      s.fromScroll ? ', from your scroll' : ''
                    }}{{ s.problem ? ': ' + s.problem : '' }}
                  </option>
                }
              }
            </select>
          </label>
        }
        @case (3) {
          @for (b of bound(); track b.spell.id; let i = $index) {
            <fieldset>
              <legend>{{ b.spell.name }}</legend>
              @let bounds = boundsOf(b.spell);
              @if (bounds.magnitude?.kind === 'dice') {
                @let m = diceField(b.choice.magnitude, bounds.magnitude!.full);
                <div class="row">
                  <label class="field"
                    >Dice
                    <select
                      [value]="m.chosen.count"
                      (change)="
                        setDice(i, 'magnitude', m, +$any($event.target).value, m.chosen.sides)
                      "
                    >
                      @for (n of countsUpTo(m.full.count); track n) {
                        <option [value]="n">{{ n }}</option>
                      }
                    </select>
                  </label>
                  <label class="field"
                    >Die
                    <select
                      [value]="m.chosen.sides"
                      (change)="
                        setDice(i, 'magnitude', m, m.chosen.count, +$any($event.target).value)
                      "
                    >
                      @for (d of sizesUpTo(m.full.sides); track d) {
                        <option [value]="d">d{{ d }}</option>
                      }
                    </select>
                  </label>
                  <span class="muted">up to {{ dice(m.full) }}</span>
                </div>
              } @else if (bounds.magnitude?.kind === 'amount') {
                <label class="field"
                  >Strength (1 to {{ $any(bounds.magnitude).full }})
                  <input
                    type="number"
                    min="1"
                    [max]="$any(bounds.magnitude).full"
                    [value]="b.choice.magnitude"
                    (input)="setNumber(i, 'magnitude', $any($event.target).value)"
                  />
                </label>
              } @else {
                <p class="muted">Nothing to scale: the spell works as written.</p>
              }
              @if (kind() === 'constant') {
                <p class="muted">Constant: always on while worn.</p>
              } @else if (bounds.duration?.kind === 'dice') {
                @let d = diceField(b.choice.duration, bounds.duration!.full);
                <div class="row">
                  <label class="field"
                    >Duration dice
                    <select
                      [value]="d.chosen.count"
                      (change)="
                        setDice(i, 'duration', d, +$any($event.target).value, d.chosen.sides)
                      "
                    >
                      @for (n of countsUpTo(d.full.count); track n) {
                        <option [value]="n">{{ n }}</option>
                      }
                    </select>
                  </label>
                  <label class="field"
                    >Die
                    <select
                      [value]="d.chosen.sides"
                      (change)="
                        setDice(i, 'duration', d, d.chosen.count, +$any($event.target).value)
                      "
                    >
                      @for (s of sizesUpTo(d.full.sides); track s) {
                        <option [value]="s">d{{ s }}</option>
                      }
                    </select>
                  </label>
                  <span class="muted">rounds, up to {{ dice(d.full) }}</span>
                </div>
              } @else if (bounds.duration?.kind === 'rounds') {
                <label class="field"
                  >Rounds (1 to {{ $any(bounds.duration).full }})
                  <input
                    type="number"
                    min="1"
                    [max]="$any(bounds.duration).full"
                    [value]="b.choice.duration"
                    (input)="setNumber(i, 'duration', $any($event.target).value)"
                  />
                </label>
              }
            </fieldset>
          }
          <p class="muted">
            Scale the effect down to make each use cheaper; never above the spell.
          </p>
        }
        @case (4) {
          <label class="field">
            Name (1 to {{ maxName }} characters)
            <input
              id="enchant-name"
              type="text"
              [maxLength]="maxName"
              [value]="name()"
              (input)="setName($any($event.target).value)"
            />
          </label>
          <p class="muted">
            It replaces {{ row()?.name }}'s name everywhere; the base item is shown under it.
          </p>
        }
        @case (5) {
          <dl class="preview">
            <dt>Charge</dt>
            <dd>{{ preview().charge }}</dd>
            <dt>Cost per use</dt>
            <dd>{{ preview().cost ?? '—' }}</dd>
            @if (kind() === 'constant') {
              <dt>Uses</dt>
              <dd>None: always on</dd>
            } @else {
              <dt>Uses</dt>
              <dd>{{ preview().uses ?? '—' }}</dd>
            }
            @if (preview().pieces !== null) {
              <dt>Pieces</dt>
              <dd>{{ preview().pieces }} (one Strikes use each)</dd>
            }
            <dt>Save DC / spell attack</dt>
            <dd>{{ preview().saveDC }} / {{ bonus(preview().spellAttack) }}</dd>
            <dt>Enchant check</dt>
            <dd>
              d20 {{ bonus(data.checkBonus) }} against DC {{ preview().dc
              }}{{ data.base.features.steadyHands ? ' (advantage: Steady Hands)' : '' }}
            </dd>
          </dl>
          <p class="muted">
            Enchanting takes {{ data.base.features.artificer ? '10 minutes' : 'one hour' }} of
            uninterrupted work out of combat. Failure breaks the gem and loses the soul{{
              data.base.gem.reusableGem ? " (Azura's Star is only emptied)" : ''
            }}; the item is kept.
          </p>
        }
      }

      @if (stepProblem(); as problem) {
        <p class="problem" id="enchant-problem">{{ problem }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        @if (step() > 0) {
          <button type="button" class="button" (click)="back()">Back</button>
        }
        <button
          type="submit"
          class="button-primary"
          [attr.aria-disabled]="!!stepProblem()"
          [attr.aria-describedby]="stepProblem() ? 'enchant-problem' : null"
        >
          {{ step() === steps.length - 1 ? 'Roll the Enchant check' : 'Next' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(32rem, calc(100vw - #{$space-4}));
      max-height: calc(100dvh - #{$space-4});
      overflow-y: auto;
      padding: $space-4;
    }
    h2 {
      margin: 0;
    }
    .step,
    .muted {
      color: $color-text-muted;
      font-size: $font-size-small;
    }
    fieldset {
      margin: 0 0 $space-3;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: $space-1;
      font-weight: $font-weight-bold;
    }
    .option {
      display: flex;
      gap: $space-2;
      align-items: center;
      min-height: $touch-target-compact;
      &.off {
        opacity: 0.7;
      }
      .muted {
        display: block;
      }
    }
    .field {
      display: grid;
      gap: 0.125rem;
      margin-bottom: $space-2;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: flex-end;
    }
    .preview {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: $space-1 $space-3;
      dt {
        color: $color-text-muted;
      }
      dd {
        margin: 0;
      }
    }
    .problem {
      color: $color-error-text;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
    }
  `,
})
export class EnchantDialog {
  protected readonly data = inject<EnchantDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<EnchantPlan | null>>(DialogRef);
  protected readonly steps = STEPS;
  protected readonly kindLabel = KIND_LABEL;
  protected readonly maxName = MAX_NAME_LENGTH;
  protected readonly bonus = formatBonus;
  protected readonly dice = diceText;
  protected readonly boundsOf = scaleBounds;
  protected readonly sizesUpTo = dieSizesUpTo;
  protected readonly countsUpTo = range;

  protected readonly step = signal(0);
  protected readonly rowKey = signal(this.data.rows[0]?.key ?? '');
  protected readonly kind = signal<CustomEnchantmentKind | null>(null);
  /** The chosen strength and duration per spell, in order (first, second). */
  protected readonly choices = signal<EnchantedSpell[]>([]);
  protected readonly name = signal('');
  private readonly nameEdited = signal(false);

  protected readonly row = computed(() => this.data.rows.find((r) => r.key === this.rowKey()));
  protected readonly kinds = computed(() => {
    const entry = this.row()?.entry;
    return entry
      ? kindOptions(entry, this.data.soul, constantMinSoul(this.data.base.features))
      : [];
  });
  protected readonly spellIds = computed(() => this.choices().map((c) => c.spellId));
  protected readonly spellOptions = computed(() => {
    const entry = this.row()?.entry;
    const kind = this.kind();
    return this.data.spells
      .map((spell) => ({
        spell,
        fromScroll: !!this.data.scrollSpellIds?.includes(spell.id),
        problem: entry && kind ? spellFitProblem(entry, spell, kind) : null,
      }))
      .sort(
        (a, b) => a.spell.levelRank - b.spell.levelRank || a.spell.name.localeCompare(b.spell.name),
      );
  });
  protected readonly bound = computed<BoundSpell[]>(() =>
    this.choices().flatMap((choice) => {
      const spell = this.data.spells.find((s) => s.id === choice.spellId);
      return spell ? [{ spell, choice }] : [];
    }),
  );
  private readonly input = computed<EnchantInput | null>(() => {
    const row = this.row();
    const kind = this.kind();
    if (!row?.entry || !kind) return null;
    return {
      ...this.data.base,
      item: row.entry,
      itemDocs: row.docs,
      kind,
      spells: this.bound(),
      name: this.name(),
    };
  });
  protected readonly preview = computed(() => enchantPreview(this.input()!));

  /** Why the current step can't go on yet (the button stays focusable and says why). */
  protected readonly stepProblem = computed<string | null>(() => {
    const input = this.input();
    switch (this.step()) {
      case 0:
        return this.row() ? null : 'Pick an item';
      case 1:
        return this.kind() ? null : 'Pick a kind of enchantment';
      case 2: {
        if (!this.choices().length) return 'Pick a spell you know';
        const misfit = this.spellOptions().find(
          (o) => this.spellIds().includes(o.spell.id) && o.problem,
        );
        return misfit?.problem ?? null;
      }
      default: {
        const problem = input ? enchantPreview(input).problem : 'Pick an item';
        if (this.step() === 3 && problem && /name/i.test(problem)) return null;
        if (this.step() === 4 && problem && !/name|characters/i.test(problem)) return null;
        return problem;
      }
    }
  });

  constructor() {
    this.pickRow(this.rowKey());
  }

  protected capacityText(r: InventoryRow): string {
    if (isParchment(r.entry)) return 'becomes a scroll: any spell level';
    const cap = r.entry?.enchantCapacity ?? 0;
    return `holds up to ${['', 'Novice', 'Apprentice', 'Journeyman', 'Expert', 'Master'][cap]} spells`;
  }

  protected pickRow(key: string): void {
    this.rowKey.set(key);
    const first = this.kinds().find((k) => k.ok);
    this.pickKind(first?.kind ?? null);
  }

  protected pickKind(kind: CustomEnchantmentKind | null): void {
    this.kind.set(kind);
    // Constant drops the duration; other kinds start at the full spell.
    this.choices.update((list) =>
      kind ? list.map((c) => fullChoice(this.spell(c.spellId)!, kind)) : list,
    );
    this.suggestName();
  }

  private spell(id: string): Spell | undefined {
    return this.data.spells.find((s) => s.id === id);
  }

  protected pickSpell(index: 0 | 1, id: string): void {
    const kind = this.kind();
    const spell = this.spell(id);
    this.choices.update((list) => {
      const next = [...list];
      if (!spell || !kind) {
        if (index === 0) return next.slice(1);
        return next.slice(0, 1);
      }
      next[index] = fullChoice(spell, kind);
      return next.filter(Boolean);
    });
    this.suggestName();
  }

  protected diceField(value: string | number | null, full: DiceExpression): DiceField {
    return { full, chosen: asDice(value) ?? full };
  }

  protected setDice(
    index: number,
    part: 'magnitude' | 'duration',
    field: DiceField,
    count: number,
    sides: number,
  ): void {
    const text = diceText({ count, sides, modifier: field.full.modifier });
    this.choices.update((list) => list.map((c, i) => (i === index ? { ...c, [part]: text } : c)));
  }

  protected setNumber(index: number, part: 'magnitude' | 'duration', text: string): void {
    const value = Number(text);
    this.choices.update((list) =>
      list.map((c, i) => (i === index ? { ...c, [part]: Number.isFinite(value) ? value : 0 } : c)),
    );
  }

  protected setName(text: string): void {
    this.nameEdited.set(true);
    this.name.set(text);
  }

  private suggestName(): void {
    const entry = this.row()?.entry;
    const kind = this.kind();
    const spells = this.bound().map((b) => b.spell);
    if (this.nameEdited() || !entry || !kind || !spells.length) return;
    this.name.set(suggestedName(entry, spells, kind));
  }

  protected back(): void {
    this.step.update((s) => Math.max(0, s - 1));
  }

  protected next(): void {
    if (this.stepProblem()) return;
    if (this.step() < STEPS.length - 1) {
      this.step.update((s) => s + 1);
      return;
    }
    this.ref.close({
      rowKey: this.rowKey(),
      kind: this.kind()!,
      spells: this.choices(),
      name: this.name().trim(),
    });
  }
}

/** Opens the enchanting dialog. Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class EnchantDialogService {
  private readonly dialog = inject(Dialog);

  async open(data: EnchantDialogData): Promise<EnchantPlan | null> {
    const ref = this.dialog.open<EnchantPlan | null>(EnchantDialog, {
      data,
      ariaLabelledBy: 'enchant-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#enchant-first',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
