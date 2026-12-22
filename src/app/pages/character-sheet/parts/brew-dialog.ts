import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  BREW_TIME_NOTE,
  effectSuggestions,
  hasKnownEffect,
  KnownEffect,
  MAX_INGREDIENTS,
  MIN_INGREDIENTS,
  visibleSharedEffects,
} from '../../../rules/alchemy';
import { formatBonus } from '../../../rules/roll-parts';
import { EffectSearch } from './effect-search';

/** An ingredient row of the inventory, with the effects the character knows. */
export interface BrewOption {
  key: string;
  name: string;
  quantity: number;
  known: KnownEffect[];
}

export interface BrewDialogData {
  options: BrewOption[];
  /** One line per apparatus kind: "Journeyman's Mortar and Pestle: +1 to the Alchemy check". */
  apparatus: string[];
  /** The Alchemy check bonus (Int mod, Prof, fatigue, Mortar and Pestle...). */
  checkBonus: number;
  proficient: boolean;
}

/**
 * Brewing a potion (Armory, "Brewing a potion"): pick 2-4 different ingredients, see which
 * known effects combine, the apparatus and the check. Returns the picked row keys; the check
 * is rolled after the dialog closes. A CDK dialog: focus trapped, Escape cancels.
 */
@Component({
  selector: 'app-brew-dialog',
  imports: [EffectSearch],
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); brew()">
      <h2 id="brew-title">Brew a potion</h2>
      <p class="hint">
        {{ timeNote }} Pick {{ min }} to {{ max }} different ingredients: one of each is used up,
        even if the brew fails.
      </p>

      <app-effect-search
        id="brew-effect"
        [suggestions]="suggestions"
        [value]="effect()"
        (valueChange)="effect.set($event)"
      />
      @if (effect().trim() && picked().length) {
        <p class="hint" aria-live="polite">
          @if (pickedWith().length) {
            Picked with {{ effect().trim() }}: {{ pickedWith().join(', ') }}.
          } @else {
            None of the picked ingredients has {{ effect().trim() }} (that you know of).
          }
        </p>
      }

      <fieldset>
        <legend>Ingredients ({{ picked().length }} of {{ max }} picked)</legend>
        @for (o of shown(); track o.key; let first = $first) {
          <label class="option" [class.match]="isPicked(o.key) && hasEffect(o)">
            <input
              type="checkbox"
              [checked]="isPicked(o.key)"
              [disabled]="!isPicked(o.key) && picked().length >= max"
              [attr.id]="first ? 'brew-first' : null"
              (change)="toggle(o.key)"
            />
            <span class="text">
              <span class="name"
                >{{ o.name }}
                @if (o.quantity > 1) {
                  <span class="muted">× {{ o.quantity }}</span>
                }
                @if (isPicked(o.key) && hasEffect(o)) {
                  <span class="visually-hidden">, has {{ effect().trim() }}</span>
                }
              </span>
              <span class="effects">
                @for (e of o.known; track e.index) {
                  <span [class.muted]="!e.name" [class.hit]="isMatch(e)"
                    >{{ e.index + 1 }}. {{ e.name ?? '???' }}</span
                  >
                }
              </span>
            </span>
          </label>
        } @empty {
          <p class="muted">No ingredient has a known effect matching "{{ effect().trim() }}".</p>
        }
      </fieldset>

      <section aria-labelledby="brew-preview" aria-live="polite">
        <h3 id="brew-preview">Preview</h3>
        @if (picked().length < min) {
          <p class="muted">Pick at least {{ min }} ingredients.</p>
        } @else if (visible().length) {
          <p>Effects you know that combine: {{ visible().join(', ') }}.</p>
        } @else {
          <p>None of the effects you know combine.</p>
        }
        <p class="muted">
          Unknown effects (???) may combine too. Every effect two ingredients share goes into the
          potion, good and bad; with none shared the brew fails.
        </p>
      </section>

      <section aria-labelledby="brew-apparatus">
        <h3 id="brew-apparatus">Apparatus</h3>
        <ul class="plain">
          @for (line of data.apparatus; track line) {
            <li>{{ line }}</li>
          }
        </ul>
      </section>

      <section aria-labelledby="brew-check">
        <h3 id="brew-check">Alchemy check: d20 {{ bonus }}</h3>
        <p class="muted">
          9 or less fails; 10-13 Bargain, 14-17 Cheap, 18-21 Standard, 22-25 Quality, 26+ Exclusive.
          @if (!data.proficient) {
            Not proficient in Alchemy: Cheap at best.
          }
        </p>
      </section>

      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button
          type="submit"
          class="button-primary"
          [attr.aria-disabled]="picked().length < min ? 'true' : null"
        >
          Brew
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
      width: min(34rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
    }
    h3 {
      margin: $space-4 0 $space-1;
      font-size: $font-size-base;
    }
    p {
      margin: 0 0 $space-1;
    }
    .hint,
    .muted {
      color: $color-text-muted;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: $space-2;
      font-weight: $font-weight-bold;
    }
    .option {
      display: flex;
      gap: $space-2;
      align-items: flex-start;
      min-height: $touch-target-compact;
      padding: $space-1 0;
    }
    .option input {
      margin-top: 0.3em;
    }
    .text {
      display: grid;
    }
    .effects {
      display: flex;
      flex-wrap: wrap;
      gap: 0 $space-3;
      font-size: $font-size-small;
    }
    .plain {
      margin: 0;
      padding-left: $space-4;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
      margin-top: $space-4;
    }
    [aria-disabled='true'] {
      opacity: 0.6;
    }
    .match {
      box-shadow: inset 3px 0 0 $color-brass;
      padding-left: $space-2;
    }
    .hit {
      color: $color-heading;
      font-weight: $font-weight-bold;
    }
    app-effect-search {
      margin-bottom: $space-3;
    }
  `,
})
export class BrewDialog {
  protected readonly data = inject<BrewDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<string[] | null>>(DialogRef);
  protected readonly min = MIN_INGREDIENTS;
  protected readonly max = MAX_INGREDIENTS;
  protected readonly timeNote = BREW_TIME_NOTE;
  protected readonly bonus = formatBonus(this.data.checkBonus).replace(/^([+-])/, '$1 ');
  protected readonly picked = signal<string[]>([]);
  /** The effect searched for: known effects only, so it never reveals a "???". */
  protected readonly effect = signal('');
  protected readonly suggestions = effectSuggestions(this.data.options.map((o) => o.known));

  /** The options with the effect (picked ones always stay, so they can be unticked). */
  protected readonly shown = computed(() => {
    if (!this.effect().trim()) return this.data.options;
    return this.data.options.filter((o) => this.isPicked(o.key) || this.hasEffect(o));
  });

  /** The picked ingredients that have the effect searched for (known effects only). */
  protected readonly pickedWith = computed(() =>
    this.data.options.filter((o) => this.isPicked(o.key) && this.hasEffect(o)).map((o) => o.name),
  );

  protected hasEffect(option: BrewOption): boolean {
    return !!this.effect().trim() && hasKnownEffect(option.known, this.effect());
  }

  /** A known effect matching the search, to highlight it. */
  protected isMatch(e: KnownEffect): boolean {
    return !!e.name && !!this.effect().trim() && hasKnownEffect([e], this.effect());
  }

  protected readonly visible = computed(() =>
    visibleSharedEffects(
      this.picked().map((k) => this.data.options.find((o) => o.key === k)?.known ?? []),
    ),
  );

  protected isPicked(key: string): boolean {
    return this.picked().includes(key);
  }

  protected toggle(key: string): void {
    this.picked.update((keys) =>
      keys.includes(key)
        ? keys.filter((k) => k !== key)
        : keys.length < MAX_INGREDIENTS
          ? [...keys, key]
          : keys,
    );
  }

  protected brew(): void {
    if (this.picked().length < MIN_INGREDIENTS) return;
    this.ref.close(this.picked());
  }
}

/** Opens the brew dialog. Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class BrewDialogService {
  private readonly dialog = inject(Dialog);

  async open(data: BrewDialogData): Promise<string[] | null> {
    const ref = this.dialog.open<string[] | null>(BrewDialog, {
      data,
      ariaLabelledBy: 'brew-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#brew-first',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
