import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AsiChoice, AttributeId, Roll } from '../../../models';
import { rollDie } from '../../../rules/dice';
import { FeatureChoice } from '../../../models';
import { choiceCount } from '../../../rules/levels';
import { formatBonus } from '../../../rules/roll-parts';
import { classColor, SHOUT_COLOR } from '../../../shared/class-color';
import { DICE_RANDOM } from '../../../shared/dice-random';
import {
  DraftEntry,
  FeatureSlotView,
  LevelChange,
  levelChangeLabel,
  levelDownPlan,
  levelDownResult,
  LevelInput,
  levelPage,
  levelTargets,
  levelUpResult,
  levelUpSummary,
  SPELLS_STAY_NOTE,
  startDrafts,
} from '../logic/level-wizard';

export interface LevelDialogData {
  input: LevelInput;
  /** Saves the change; returns the problem to show, or null once saved. */
  submit: (change: LevelChange) => Promise<string | null>;
}

type Stage = 'pick' | 'page' | 'summary' | 'down';

/**
 * Changing the character's level (decided by the DM at the table). First the target level;
 * levelling up then shows one page per level (what it gives, the choices it needs), then a
 * summary to confirm; levelling down shows what will be lost. Nothing is saved before the
 * final button. A CDK dialog: focus trapped, Escape cancels.
 */
@Component({
  selector: 'app-level-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); next()">
      <h2 id="level-title">{{ title() }}</h2>
      <p class="step" id="level-step" tabindex="-1" aria-live="polite">{{ stepText() }}</p>

      @switch (stage()) {
        @case ('pick') {
          <p>Current level: {{ from }}</p>
          <label class="field">
            <span>New level</span>
            <select id="level-first" (change)="target.set(+$any($event.target).value)">
              @for (l of targets; track l) {
                <option [value]="l" [selected]="l === target()">{{ l }}</option>
              }
            </select>
          </label>
          <p class="muted">
            Your DM decides when you level. Every change is written to the Journal.
          </p>
        }
        @case ('page') {
          @let p = page();
          @if (p.remembered) {
            <p class="note">Filled in with your picks from last time: keep or change them.</p>
          }
          <section aria-labelledby="gains-title">
            <h3 id="gains-title">Level {{ p.level }} gives</h3>
            <ul class="gains">
              <li>One more hit die ({{ p.health.die }})</li>
              <li>
                Base magicka +{{ p.magicka.total }}: half your Intelligence
                {{ p.magicka.intelligence }} ({{ p.magicka.half }}) + Int mod ({{
                  bonus(p.magicka.intMod)
                }}), minimum 1{{
                  p.magicka.bonus ? ', + ' + p.magicka.bonus + ' (Arcane Devotion)' : ''
                }}
                <span class="muted"> · race and birthsign percentages apply on top</span>
              </li>
              @if (p.gains.proficiency; as prof) {
                <li>Proficiency bonus {{ bonus(prof.before) }} → {{ bonus(prof.after) }}</li>
              }
              @for (s of p.gains.spellLevels; track s) {
                <li>You can now learn {{ s }}</li>
              }
              @for (s of p.gains.shouts; track s) {
                <li>
                  You learn the shout <strong class="tint class-dragon-shouts">{{ s }}</strong>
                </li>
              }
              @for (g of p.gains.features; track g.feature.name) {
                <li>
                  <strong class="tint" [class]="classTint">{{ g.feature.name }}</strong>
                  <span class="muted"> ({{ g.owner }})</span>
                  <p class="text">{{ g.feature.text }}</p>
                </li>
              }
            </ul>
          </section>

          <fieldset>
            <legend>
              Health: one {{ p.health.die }} + Endurance mod ({{ bonus(p.health.endMod) }})
            </legend>
            <label class="option">
              <input
                type="radio"
                name="health"
                [checked]="draft().health?.method === 'rolled'"
                (change)="rollHealth()"
              />
              <span>Rolled: {{ rolled() ?? rollsText() }}</span>
            </label>
            <label class="option">
              <input
                type="radio"
                name="health"
                [checked]="draft().health?.method === 'manual'"
                (change)="setHealth({ method: 'manual', value: manualValue() })"
              />
              <span>Enter my own roll</span>
            </label>
            @if (draft().health?.method === 'manual') {
              <label class="field indent">
                <span>Your roll (1-{{ p.health.sides }})</span>
                <input
                  id="level-manual"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  [max]="p.health.sides"
                  [value]="manualText()"
                  [attr.aria-invalid]="p.health.problem ? 'true' : null"
                  (input)="typeHealth($any($event.target).value)"
                />
              </label>
            }
            <label class="option">
              <input
                type="radio"
                name="health"
                [checked]="draft().health?.method === 'average'"
                (change)="setHealth({ method: 'average', value: p.health.average })"
              />
              <span>Take the average ({{ p.health.average }})</span>
            </label>
            @if (p.health.total !== null) {
              <p class="note">Health +{{ p.health.total }} (minimum 1 per level)</p>
            }
          </fieldset>

          @if (p.subclass; as sub) {
            <fieldset>
              <legend class="tint" [class]="classTint">{{ sub.title }}: choose one</legend>
              @for (s of sub.options; track s.id) {
                <label class="option top">
                  <input
                    type="radio"
                    name="subclass"
                    [checked]="draft().subclassId === s.id"
                    [disabled]="!!sub.blocked[s.id]"
                    [attr.aria-describedby]="sub.blocked[s.id] ? 'blocked-' + s.id : null"
                    (change)="patch({ subclassId: s.id })"
                  />
                  <span>
                    <strong class="tint" [class]="classTint">{{ s.name }}</strong>
                    @if (sub.blocked[s.id]; as why) {
                      <span class="block note" [id]="'blocked-' + s.id">{{ why }}</span>
                    }
                    <span class="block">{{ s.description }}</span>
                    <span class="block muted">{{ s.grants }}</span>
                  </span>
                </label>
                <details>
                  <summary>{{ s.name }} features</summary>
                  <ul class="gains">
                    @for (f of s.features; track f.name) {
                      <li>
                        <strong class="tint" [class]="classTint">{{ f.name }}</strong> (level
                        {{ f.level }}): {{ f.text }}
                      </li>
                    }
                  </ul>
                </details>
              }
            </fieldset>
          }

          @if (p.tale; as tale) {
            <fieldset>
              <legend class="tint" [class]="classTint">Bardic Tale: choose one</legend>
              @if (tale.taken.length) {
                <p class="muted">Already yours: {{ tale.taken.join(', ') }}</p>
              }
              @for (t of tale.options; track t.name) {
                <label class="option top">
                  <input
                    type="radio"
                    name="tale"
                    [checked]="draft().tale === t.name"
                    (change)="patch({ tale: t.name })"
                  />
                  <span>
                    <strong class="tint" [class]="classTint">{{ t.name }}</strong>
                    <span class="block">{{ t.text }}</span>
                  </span>
                </label>
              }
            </fieldset>
          }

          @if (p.asi; as asi) {
            <fieldset>
              <legend class="tint" [class]="classTint">Attribute Score Improvement</legend>
              <label class="option">
                <input
                  type="radio"
                  name="asi-kind"
                  [checked]="draft().asi?.kind === 'single'"
                  (change)="setAsi({ kind: 'single', attribute: asiFirst() })"
                />
                <span>+2 to one attribute</span>
              </label>
              <label class="option">
                <input
                  type="radio"
                  name="asi-kind"
                  [checked]="draft().asi?.kind === 'pair'"
                  (change)="setAsi({ kind: 'pair', attributes: [asiFirst(), asiSecond()] })"
                />
                <span>+1 to two different attributes</span>
              </label>
              @if (draft().asi; as chosen) {
                <div class="row indent">
                  @for (slot of asiSlots(chosen); track slot) {
                    <label class="field">
                      <span>{{ slot === 0 ? 'Attribute' : 'Second attribute' }}</span>
                      <select (change)="setAsiAttribute(slot, $any($event.target).value)">
                        @for (a of attributes; track a.id) {
                          <option [value]="a.id" [selected]="asiAttribute(chosen, slot) === a.id">
                            {{ a.name }} ({{ asi.scores[a.id] }})
                          </option>
                        }
                      </select>
                    </label>
                  }
                </div>
              }
            </fieldset>
          }

          @for (f of p.features; track f.slot.choice.id) {
            <fieldset>
              <legend class="tint" [class]="f.slot.choice.kind === 'shout' ? shoutTint : classTint">
                {{ f.slot.feature.feature.name }}: {{ choiceText(f.slot.choice) }}
              </legend>
              @if (f.slot.choice.kind === 'spellMastery') {
                @for (group of ['Apprentice', 'Journeyman']; track group) {
                  <p class="muted">{{ group }} spell</p>
                  @for (o of groupOptions(f, group); track o.id) {
                    <label class="option">
                      <input
                        type="radio"
                        [name]="'mastery-' + group"
                        [checked]="f.values.includes(o.id)"
                        (change)="pickMastery(f, group, o.id)"
                      />
                      <span>{{ o.label }}</span>
                    </label>
                  } @empty {
                    <p class="muted">None known.</p>
                  }
                }
              } @else {
                @for (o of f.options; track o.id) {
                  <label class="option">
                    <input
                      [type]="single(f) ? 'radio' : 'checkbox'"
                      [name]="'choice-' + f.slot.choice.id"
                      [checked]="f.values.includes(o.id)"
                      (change)="toggle(f, o.id, $any($event.target).checked)"
                    />
                    <span>
                      {{ o.label }}
                      @if (o.note) {
                        <span class="muted"> · {{ o.note }}</span>
                      }
                    </span>
                  </label>
                } @empty {
                  <p class="muted">Nothing can be picked.</p>
                }
              }
            </fieldset>
          }
        }
        @case ('summary') {
          @let s = summary();
          <table class="summary">
            <caption class="visually-hidden">
              Before and after
            </caption>
            <tbody>
              @for (r of s.rows; track r.label) {
                <tr [class.changed]="r.before !== r.after">
                  <th scope="row">{{ r.label }}</th>
                  <td>{{ r.before }} → {{ r.after }}</td>
                </tr>
              }
            </tbody>
          </table>
          @for (block of summaryBlocks(); track block.title) {
            @if (block.items.length) {
              <h3>{{ block.title }}</h3>
              <ul class="gains">
                @for (item of block.items; track $index) {
                  <li>{{ item }}</li>
                }
              </ul>
            }
          }
        }
        @case ('down') {
          @let d = downPlan();
          <p class="warning" role="note">
            Levelling down removes everything below. Your picks are remembered and offered again
            when you level up through these levels.
          </p>
          @for (l of d.levels; track l.level) {
            <h3>Level {{ l.level }}</h3>
            <ul class="gains">
              <li>You lose {{ l.health }} Health, {{ l.magicka }} base magicka and one hit die</li>
              @for (f of l.features; track f) {
                <li>You lose {{ f }}</li>
              }
              @for (c of l.choices; track c) {
                <li>You lose your {{ c }}</li>
              }
            </ul>
          }
          <table class="summary">
            <caption class="visually-hidden">
              Before and after
            </caption>
            <tbody>
              @for (r of d.rows; track r.label) {
                <tr [class.changed]="r.before !== r.after">
                  <th scope="row">{{ r.label }}</th>
                  <td>{{ r.before }} → {{ r.after }}</td>
                </tr>
              }
            </tbody>
          </table>
          <p>{{ spellsNote }}</p>
          @if (d.spellsTooHigh.length) {
            <p class="muted">Marked "Too high for your level": {{ d.spellsTooHigh.join(', ') }}</p>
          }
        }
      }

      @if (problem(); as problem) {
        <p class="problem" id="level-problem" role="alert">{{ problem }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close()">Cancel</button>
        @if (stage() !== 'pick') {
          <button type="button" class="button" (click)="back()">Back</button>
        }
        <button
          type="submit"
          [class]="stage() === 'down' ? 'button-danger' : 'button-primary'"
          [attr.aria-disabled]="!!problem() || saving() ? 'true' : null"
          [attr.aria-describedby]="problem() ? 'level-problem' : null"
        >
          {{ nextText() }}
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
      width: min(36rem, calc(100vw - #{$space-4}));
      max-height: calc(100dvh - #{$space-4});
      position: relative;
      overflow-y: auto;
      padding: $space-4;
    }
    h2,
    h3 {
      margin: 0;
    }
    h3 {
      margin-top: $space-3;
      font-size: $font-size-base;
    }
    .step,
    .muted {
      color: $color-text-muted;
      font-size: $font-size-small;
    }
    .step:focus {
      outline: none;
    }
    .note {
      color: $color-heading;
    }
    .warning {
      padding: $space-2 $space-3;
      border: 1px solid $color-error-border;
      background: $color-error-bg;
    }
    .gains {
      margin: $space-1 0 $space-2;
      padding-left: $space-4;
    }
    .text {
      margin: 0.125rem 0 0;
    }
    .block {
      display: block;
    }
    fieldset {
      margin: $space-3 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: $space-1;
      font-weight: $font-weight-bold;
    }
    // Names and headings of the class's features and choices, and of shouts.
    .tint {
      @include class-color;
    }
    .option {
      display: flex;
      gap: $space-2;
      align-items: center;
      min-height: $touch-target-compact;
      &.top {
        align-items: flex-start;
        input {
          margin-top: 0.3rem;
        }
      }
    }
    .field {
      display: grid;
      gap: 0.125rem;
      margin-bottom: $space-2;
    }
    .indent {
      margin-left: $space-4;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
    }
    details {
      margin: 0 0 $space-2 $space-4;
    }
    .summary {
      width: 100%;
      border-collapse: collapse;
      th {
        text-align: left;
        font-weight: normal;
        color: $color-text-muted;
      }
      th,
      td {
        padding: 0.125rem $space-2 0.125rem 0;
      }
      .changed td {
        color: $color-heading;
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
export class LevelDialog {
  protected readonly data = inject<LevelDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly input = this.data.input;
  private readonly random = inject(DICE_RANDOM);
  /** The roll made on each page: going back to "Rolled" never rolls again. */
  private readonly rolls = new Map<number, number>();
  protected readonly from = this.input.character.level;
  protected readonly targets = levelTargets(this.from);
  protected readonly attributes = this.input.data.skills.attributes;
  protected readonly bonus = formatBonus;
  protected readonly classTint = classColor(this.input.character.classId);
  protected readonly shoutTint = SHOUT_COLOR;
  protected readonly spellsNote = SPELLS_STAY_NOTE;

  protected readonly target = signal(this.from < 20 ? this.from + 1 : this.from - 1);
  protected readonly stage = signal<Stage>('pick');
  private readonly drafts = signal<DraftEntry[]>([]);
  private readonly index = signal(0);
  protected readonly saving = signal(false);
  private readonly saveError = signal<string | null>(null);
  /** The text typed in "Your roll", so a half-typed number stays visible. */
  protected readonly manualText = signal('');

  protected readonly page = computed(() => levelPage(this.input, this.drafts(), this.index()));
  protected readonly draft = computed(() => this.drafts()[this.index()]);
  protected readonly summary = computed(() => levelUpSummary(this.input, this.drafts()));
  protected readonly downPlan = computed(() => levelDownPlan(this.input, this.target()));
  protected readonly rolled = computed(() => {
    const h = this.draft()?.health;
    return h?.method === 'rolled' ? h.value : null;
  });

  protected readonly title = computed(() =>
    this.stage() === 'pick' ? 'Change level' : levelChangeLabel(this.from, this.target()),
  );
  protected readonly stepText = computed(() => {
    switch (this.stage()) {
      case 'pick':
        return 'Pick the level your DM gave you.';
      case 'page':
        return `Level ${this.page().level} · step ${this.index() + 1} of ${this.drafts().length + 1}`;
      case 'summary':
        return `Summary · step ${this.drafts().length + 1} of ${this.drafts().length + 1}`;
      case 'down':
        return `From level ${this.from} to ${this.target()}: what you lose`;
    }
  });
  protected readonly nextText = computed(() => {
    if (this.saving()) return 'Saving…';
    switch (this.stage()) {
      case 'pick':
        return levelChangeLabel(this.from, this.target());
      case 'page':
        return 'Next';
      case 'summary':
        return 'Confirm level up';
      case 'down':
        return `Level down to ${this.target()}`;
    }
  });
  /** Why the main button can't go on yet (it stays focusable and says why). */
  protected readonly problem = computed<string | null>(() => {
    if (this.saveError()) return this.saveError();
    if (this.stage() === 'page') return this.page().problems[0] ?? null;
    return null;
  });
  protected readonly summaryBlocks = computed(() => {
    const s = this.summary();
    return [
      { title: 'New features', items: s.features },
      { title: 'Your choices', items: s.choices },
      { title: 'Newly learnable spells', items: s.spellLevels },
      { title: 'Magicka', items: s.magicka },
    ];
  });

  protected rollsText(): string {
    const value = this.rolls.get(this.index());
    return value === undefined ? 'roll now' : String(value);
  }

  protected manualValue(): number {
    const value = Number(this.manualText());
    return this.manualText().trim() === '' ? Number.NaN : value;
  }

  protected patch(change: Partial<DraftEntry>): void {
    const i = this.index();
    this.drafts.update((list) => list.map((d, j) => (j === i ? { ...d, ...change } : d)));
  }

  protected setHealth(health: Roll): void {
    this.patch({ health });
  }

  protected rollHealth(): void {
    if (this.rolled() !== null) return;
    const index = this.index();
    const value = this.rolls.get(index) ?? rollDie(this.page().health.sides, this.random);
    this.rolls.set(index, value);
    this.patch({ health: { method: 'rolled', value } });
  }

  protected typeHealth(text: string): void {
    this.manualText.set(text);
    this.patch({ health: { method: 'manual', value: this.manualValue() } });
  }

  protected asiFirst(): AttributeId {
    const asi = this.draft().asi;
    return asi ? this.asiAttribute(asi, 0) : this.attributes[0].id;
  }

  protected asiSecond(): AttributeId {
    const asi = this.draft().asi;
    if (asi?.kind === 'pair') return asi.attributes[1];
    return this.attributes.find((a) => a.id !== this.asiFirst())!.id;
  }

  protected asiSlots(asi: AsiChoice): number[] {
    return asi.kind === 'single' ? [0] : [0, 1];
  }

  protected asiAttribute(asi: AsiChoice, slot: number): AttributeId {
    return asi.kind === 'single' ? asi.attribute : asi.attributes[slot];
  }

  protected setAsi(asi: AsiChoice): void {
    this.patch({ asi });
  }

  protected setAsiAttribute(slot: number, id: AttributeId): void {
    const asi = this.draft().asi;
    if (!asi) return;
    if (asi.kind === 'single') this.setAsi({ kind: 'single', attribute: id });
    else {
      const attributes: [AttributeId, AttributeId] = [...asi.attributes];
      attributes[slot] = id;
      this.setAsi({ kind: 'pair', attributes });
    }
  }

  protected choiceText(choice: FeatureChoice): string {
    switch (choice.kind) {
      case 'expertise':
        return `expertise in ${choice.count === 1 ? 'one skill' : `${choice.count} skills`}`;
      case 'school':
        return `${choice.count === 1 ? 'one school' : `${choice.count} schools`}`;
      case 'schoolFocus':
        return 'one school (the same again raises it)';
      case 'spellMastery':
        return 'one Apprentice and one Journeyman spell you know';
      case 'shout':
        return `${choice.count === 1 ? 'one shout' : `${choice.count} shouts`} (${choice.list} list)`;
    }
  }

  protected single(f: FeatureSlotView): boolean {
    return choiceCount(f.slot.choice) === 1;
  }

  protected groupOptions(f: FeatureSlotView, group: string) {
    return f.options.filter((o) => o.group === group);
  }

  private setChoice(f: FeatureSlotView, values: string[]): void {
    this.patch({ choices: { ...this.draft().choices, [f.slot.choice.id]: values } });
  }

  protected toggle(f: FeatureSlotView, id: string, checked: boolean): void {
    if (this.single(f)) this.setChoice(f, [id]);
    else this.setChoice(f, checked ? [...f.values, id] : f.values.filter((v) => v !== id));
  }

  protected pickMastery(f: FeatureSlotView, group: string, id: string): void {
    const others = f.values.filter((v) => f.options.find((o) => o.id === v)?.group !== group);
    const apprentice = group === 'Apprentice';
    this.setChoice(f, apprentice ? [id, ...others] : [...others, id]);
  }

  /** Moves focus to the step line, so screen readers hear the new page. */
  private focusStep(): void {
    setTimeout(() => {
      const step = document.getElementById('level-step');
      step?.focus();
      step?.scrollIntoView({ block: 'nearest' });
    });
  }

  private enterPage(index: number): void {
    this.index.set(index);
    const draft = this.drafts()[index];
    if (draft.health?.method === 'rolled') this.rolls.set(index, draft.health.value);
    this.manualText.set(
      draft.health?.method === 'manual' && Number.isFinite(draft.health.value)
        ? String(draft.health.value)
        : '',
    );
    // The site rolls by default; the player can type their own or take the average.
    if (!draft.health) this.rollHealth();
    this.stage.set('page');
    this.focusStep();
  }

  protected back(): void {
    this.saveError.set(null);
    const stage = this.stage();
    if (stage === 'summary') this.enterPage(this.drafts().length - 1);
    else if (stage === 'page' && this.index() > 0) this.enterPage(this.index() - 1);
    else {
      this.stage.set('pick');
      this.focusStep();
    }
  }

  protected async next(): Promise<void> {
    if (this.saving() || this.problem()) return;
    switch (this.stage()) {
      case 'pick':
        if (this.target() > this.from) {
          this.drafts.set(startDrafts(this.input, this.target()));
          this.enterPage(0);
        } else {
          this.stage.set('down');
          this.focusStep();
        }
        return;
      case 'page':
        if (this.index() < this.drafts().length - 1) this.enterPage(this.index() + 1);
        else {
          this.stage.set('summary');
          this.focusStep();
        }
        return;
      case 'summary':
        return this.save(levelUpResult(this.input, this.drafts()));
      case 'down':
        return this.save(levelDownResult(this.input, this.target()));
    }
  }

  private async save(result: LevelChange | { problem: string }): Promise<void> {
    if ('problem' in result) {
      this.saveError.set(result.problem);
      return;
    }
    this.saving.set(true);
    const problem = await this.data.submit(result);
    this.saving.set(false);
    if (problem) this.saveError.set(problem);
    else this.ref.close(true);
  }
}

@Injectable({ providedIn: 'root' })
export class LevelDialogService {
  private readonly dialog = inject(Dialog);

  async open(data: LevelDialogData): Promise<boolean> {
    const ref = this.dialog.open<boolean>(LevelDialog, {
      data,
      ariaLabelledBy: 'level-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#level-first',
    });
    return (await firstValueFrom(ref.closed)) ?? false;
  }
}
