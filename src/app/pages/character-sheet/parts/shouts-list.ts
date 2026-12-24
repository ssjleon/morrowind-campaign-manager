import { Component, computed, inject, input } from '@angular/core';
import { Shout } from '../../../models';
import { SHOUT_WORD_LEVELS } from '../../../rules/levels';
import { SheetStore } from '../sheet-store';
import { ShoutControls, VoiceStatus } from './shout-controls';

/**
 * The shouts a Tongue or Graybeard knows: the Voice, then each shout with its controls. The
 * Features tab also lists what 1, 2 and 3 words do; `compact` (the Actions block) leaves that out.
 */
@Component({
  selector: 'app-shouts-list',
  imports: [ShoutControls, VoiceStatus],
  template: `
    @if (!compact()) {
      <p class="muted">
        You can speak up to {{ view().levels.shoutWords }}
        {{ view().levels.shoutWords === 1 ? 'word' : 'words' }} of power. A shout is not a spell: no
        magicka, and Silence can't stop it.
      </p>
    }
    <app-voice-status />
    @for (note of view().featureNotes.shout; track note) {
      <p class="muted">{{ note }}</p>
    }
    <ul class="list">
      @for (s of view().shouts; track s.shout.id) {
        <li class="entry class-dragon-shouts">
          <div class="row">
            <span class="name class-dragon-shouts">{{ s.shout.name }}</span>
            <span class="muted">{{ s.shout.words }} · {{ s.shout.category }}</span>
          </div>
          @if (!compact()) {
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
          }
          <app-shout-controls [shout]="s" />
        </li>
      }
    </ul>
    @if (compact()) {
      <p class="muted">What each word does is in the Features tab, under Shouts.</p>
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
      margin-top: $space-2;
      padding: $space-1 0 $space-1 $space-2;
      border-left: $class-bar solid $color-class-dragon-shouts-text;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .name {
      flex: 1;
      color: $color-class-dragon-shouts-text;
    }
    .muted {
      @include muted-small;
      margin: $space-1 0 0;
    }
    .row .muted {
      margin: 0;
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
export class ShoutsList {
  readonly compact = input(false);
  private readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);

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
