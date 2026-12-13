import { Component, computed, inject } from '@angular/core';
import { Shout } from '../../../models';
import { SHOUT_WORD_LEVELS } from '../../../rules/levels';
import { featureColor } from '../../../shared/class-color';
import { FeatureView } from '../logic/derive';
import { Panel } from '../../../shared/panel/panel';
import { SheetStore } from '../sheet-store';
import { FeatureRow } from './feature-row';
import { ShoutControls, VoiceStatus } from './shout-controls';

const USABLE_GROUPS = [
  { kind: 'power', heading: 'Powers' },
  { kind: 'toggle', heading: 'Toggles' },
  { kind: 'reaction', heading: 'Reactions' },
] as const;

/** Powers, toggles and reactions with their buttons, then the other features and shouts. */
@Component({
  selector: 'app-features-tab',
  imports: [FeatureRow, ShoutControls, VoiceStatus],
  template: `
    @for (group of groups(); track group.heading) {
      <h3 class="heading">{{ group.heading }}</h3>
      <ul class="list">
        @for (f of group.features; track f.key) {
          <li class="entry" [class]="color(f)">
            <app-feature-row [feature]="f" />
            <p class="muted">{{ sourceText(f) }}</p>
          </li>
        }
      </ul>
    }
    <h3 class="heading">Features and traits</h3>
    <ul class="list">
      @for (f of passives(); track f.key) {
        <li class="entry" [class]="color(f)">
          <div class="row">
            <span class="name" [class]="color(f)">{{ f.name }}</span>
            <span class="muted">{{ sourceText(f) }}</span>
          </div>
          <p class="text">{{ f.text }}</p>
          @for (pick of f.picks ?? []; track $index) {
            <p class="pick">Your pick: {{ pick }}</p>
          }
          @for (dc of f.dcs; track dc.label) {
            <p class="muted">{{ dc.label }}: DC {{ dc.value }}</p>
          }
          @if (f.kind === 'inPlay' && f.reason) {
            <p class="muted">At the table: {{ f.reason }}</p>
          }
        </li>
      }
    </ul>
    @if (view().shouts.length) {
      <h3 class="heading class-dragon-shouts">Shouts</h3>
      <p class="muted">
        You can speak up to {{ view().levels.shoutWords }}
        {{ view().levels.shoutWords === 1 ? 'word' : 'words' }} of power. A shout is not a spell: no
        magicka, and Silence can't stop it.
      </p>
      <app-voice-status />
      @for (note of view().featureNotes.shout; track note) {
        <p class="muted">{{ note }}</p>
      }
      <ul class="list">
        @for (s of view().shouts; track s.shout.id) {
          <li class="entry class-dragon-shouts">
            <div class="row">
              <span class="name class-dragon-shouts">{{ s.shout.name }}</span>
              <span class="muted"
                >{{ s.shout.words }} · {{ s.shout.category
                }}{{ s.shout.save !== '—' ? ' · ' + s.shout.save + ' save' : '' }}</span
              >
            </div>
            <dl class="words">
              @for (w of words(s.shout); track w.label) {
                <div>
                  <dt>
                    {{ w.label }}
                    @if (w.count > view().levels.shoutWords) {
                      <span class="muted">(level {{ w.from }})</span>
                    }
                  </dt>
                  <dd>{{ w.text }}</dd>
                </div>
              }
            </dl>
            @if (s.shout.note) {
              <p class="muted">{{ s.shout.note }}</p>
            }
            <app-shout-controls [shout]="s" />
          </li>
        }
      </ul>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .heading {
      @include group-heading;
      @include class-color;
      &:first-child {
        margin-top: 0;
      }
    }
    .list {
      @include plain-list;
    }
    .entry {
      padding: $space-2 0;
    }
    .entry + .entry {
      border-top: 1px solid $color-brass-dark;
    }
    // Class features and shouts: a bar in their colour.
    .entry[class*='class-'] {
      padding-left: $space-2;
      border-left: $class-bar solid;
      @include class-color(border-left-color);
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
      @include class-color;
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
    .pick {
      margin: $space-1 0 0;
      color: $color-heading;
    }
    .words {
      margin: $space-1 0 0;
      div {
        display: flex;
        gap: $space-2;
      }
      dt {
        flex: 0 0 5.5rem;
        color: $color-heading;
      }
      dd {
        margin: 0;
      }
    }
  `,
})
export class FeaturesTab {
  private readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);

  protected readonly groups = computed(() =>
    USABLE_GROUPS.map((g) => ({
      heading: g.heading,
      features: this.view().features.filter((f) => f.kind === g.kind),
    })).filter((g) => g.features.length),
  );
  protected readonly passives = computed(() =>
    this.view().features.filter((f) => f.kind === 'passive' || f.kind === 'inPlay'),
  );

  protected color(f: FeatureView): string {
    return featureColor(f, this.view().cls.id);
  }

  protected sourceText(f: FeatureView): string {
    return f.source + (f.level ? ' · level ' + f.level : '');
  }

  /** The three word counts, with the level each can first be spoken at. */
  protected words(shout: Shout): { label: string; count: number; from: number; text: string }[] {
    const [one, two, three] = SHOUT_WORD_LEVELS;
    return [
      { label: 'One word', count: 1, from: one, text: shout.effects.oneWord },
      { label: 'Two words', count: 2, from: two, text: shout.effects.twoWords },
      { label: 'Three words', count: 3, from: three, text: shout.effects.threeWords },
    ];
  }
}

/**
 * The powers and toggles used most in a fight (bonus actions, reactions, anything with
 * uses or a cost), next to Resources. Empty characters show nothing.
 */
@Component({
  selector: 'app-powers-panel',
  imports: [FeatureRow, Panel, ShoutControls, VoiceStatus],
  template: `
    @let shouts = store.view()?.shouts ?? [];
    @if (quick().length || shouts.length) {
      <app-panel heading="Powers" collapseKey="powers">
        <ul class="list">
          @for (f of quick(); track f.key) {
            <li class="entry"><app-feature-row [feature]="f" [compact]="true" /></li>
          }
          @if (shouts.length) {
            <li class="entry"><app-voice-status /></li>
          }
          @for (s of shouts; track s.shout.id) {
            <li class="entry">
              <span class="name class-dragon-shouts">{{ s.shout.name }}</span>
              <app-shout-controls [shout]="s" />
            </li>
          }
        </ul>
        <p class="muted">Every feature, with its text, is in the Features tab.</p>
      </app-panel>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list {
      @include plain-list;
    }
    .entry {
      padding: $space-2 0;
    }
    .entry + .entry {
      border-top: 1px solid $color-brass-dark;
    }
    .name {
      color: $color-heading;
      @include class-color;
    }
    .muted {
      @include muted-small;
      margin: $space-1 0 0;
    }
  `,
})
export class PowersPanel {
  protected readonly store = inject(SheetStore);
  protected readonly quick = computed(() =>
    (this.store.view()?.features ?? []).filter(
      (f) =>
        (f.kind === 'power' || f.kind === 'toggle' || f.kind === 'reaction') &&
        (f.uses !== null ||
          !!f.cost.fatigue ||
          !!f.cost.magicka ||
          f.on ||
          // Monk techniques, Relentless Fury: used often in a fight.
          f.results.some((r) => r.type === 'techniques' || r.type === 'escalatingSave')) &&
        f.action !== 'shortRest',
    ),
  );
}

/** Free-text notes, saved with the rest of the sheet (not logged). */
@Component({
  selector: 'app-notes-tab',
  template: `
    <label for="sheet-notes" class="label">Notes</label>
    <textarea
      id="sheet-notes"
      rows="12"
      maxlength="10000"
      [value]="notes()"
      (input)="onInput($event)"
    ></textarea>
    <p class="hint">{{ notes().length }} / 10000</p>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .label {
      display: block;
      margin-bottom: $space-1;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      resize: vertical;
    }
    .hint {
      @include muted-small;
      margin: $space-1 0 0;
      text-align: right;
    }
  `,
})
export class NotesTab {
  private readonly store = inject(SheetStore);
  protected readonly notes = computed(() => this.store.state()?.notes ?? '');

  protected onInput(event: Event): void {
    this.store.setNotes((event.target as HTMLTextAreaElement).value);
  }
}
