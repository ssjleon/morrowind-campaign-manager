import { Component, computed, inject, input, signal } from '@angular/core';
import { FeatureRunner } from '../feature-runner';
import { ShoutView } from '../logic/derive';
import { RollOutcome } from '../roller';
import { SheetStore } from '../sheet-store';
import { VOICE_LOCKED } from '../../../rules/shouts';
import { DcTip } from './dc-tip';
import { RollButton } from './roll-button';

let nextId = 0;

/**
 * Shouting one known shout: how many words (up to the character's limit) and Shout. The
 * result shows the effect, the Voice DC and its damage dice to roll.
 */
@Component({
  selector: 'app-shout-controls',
  imports: [DcTip, RollButton],
  template: `
    @let s = shout();
    <div class="controls">
      @if (s.options.length > 1 && !store.readOnly()) {
        <label [for]="id">Words</label>
        <select [id]="id" (change)="words.set(+$any($event.target).value)">
          @for (o of s.options; track o.words) {
            <option [value]="o.words" [selected]="o.words === picked()">{{ o.words }}</option>
          }
        </select>
      }
      @if (store.readOnly()) {
      } @else if (keeper(); as k) {
        <label>
          <input
            type="checkbox"
            [checked]="keep()"
            (change)="keep.set($any($event.target).checked)"
          />
          {{ k.name }}: the Voice stays ready
        </label>
      }
      <app-roll-button
        variant="action"
        text="Shout"
        [label]="s.shout.name"
        [blocked]="s.problem"
        [run]="run"
      />
      @if (s.dc; as dc) {
        <span class="muted"><app-dc-tip [dc]="dc" /></span>
      }
      @if (bonus(); as text) {
        <span class="muted">{{ text }}</span>
      }
      @if (s.oncePerLongRest) {
        <span class="muted">{{ s.used ? 'Used until a long rest' : 'Once per long rest' }}</span>
      }
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      margin-top: $space-1;
    }
    .muted {
      @include muted-small;
    }
  `,
})
export class ShoutControls {
  readonly shout = input.required<ShoutView>();
  private readonly runner = inject(FeatureRunner);
  protected readonly id = `shout-words-${nextId++}`;
  protected readonly words = signal<number | null>(null);
  /** The most words the character can speak, unless another number was picked. */
  protected readonly picked = computed(() => {
    const options = this.shout().options;
    const chosen = options.find((o) => o.words === this.words());
    return (chosen ?? options[options.length - 1])?.words ?? 1;
  });

  /** "+2d6 (Dragon Aspect)" on the damage. */
  protected readonly bonus = computed(
    () => this.shout().options.find((o) => o.words === this.picked())?.bonus ?? null,
  );

  /** Master of the Way: ticked for this shout (offered when three words would lock the Voice). */
  protected readonly keep = signal(false);
  protected readonly store = inject(SheetStore);
  protected readonly keeper = computed(() => {
    const option = this.shout().options.find((o) => o.words === this.picked());
    return option?.voice === 3 ? (this.store.view()?.voiceKeeper ?? null) : null;
  });

  protected readonly run = (): RollOutcome => {
    const keep = this.keep() && !!this.keeper();
    this.keep.set(false);
    return this.runner.shout(this.shout().shout.id, this.picked(), keep);
  };
}

/**
 * The Voice: ready, or recovering after a shout, with "Voice ready" once its turns pass
 * (disabled after three words: only a short rest frees it).
 */
@Component({
  selector: 'app-voice-status',
  template: `
    @let voice = store.view()?.voice;
    @if (voice) {
      <div class="row">
        <span>Voice: {{ voice.text }}</span>
        @if (voice.state && !store.readOnly()) {
          <button
            type="button"
            class="small"
            [disabled]="voice.state === 3"
            [attr.aria-describedby]="voice.state === 3 ? id : null"
            (click)="ready()"
          >
            Voice ready
          </button>
          @if (voice.state === 3) {
            <span class="muted" [id]="id">{{ locked }}</span>
          }
        }
      </div>
      @if (problem(); as text) {
        <p class="field-error" role="alert">{{ text }}</p>
      }
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .small {
      @include small-button;
    }
    .muted {
      @include muted-small;
    }
  `,
})
export class VoiceStatus {
  protected readonly id = `voice-locked-${nextId++}`;
  protected readonly locked = VOICE_LOCKED;
  protected readonly store = inject(SheetStore);
  private readonly runner = inject(FeatureRunner);
  protected readonly problem = signal<string | null>(null);

  protected ready(): void {
    this.problem.set(this.runner.voiceReady());
  }
}
