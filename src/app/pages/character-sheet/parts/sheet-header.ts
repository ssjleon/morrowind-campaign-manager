import { Component, computed, inject } from '@angular/core';
import { formatBonus } from '../../../rules/roll-parts';
import { SheetStore } from '../sheet-store';

/** The header bar: who the character is, and the numbers used everywhere. */
@Component({
  selector: 'app-sheet-header',
  template: `
    @let v = view();
    <header class="bar">
      <div class="identity">
        <h1>{{ store.character()?.name }}</h1>
        <p class="who">
          {{ v.sexLabel }} {{ v.race.name }} · {{ v.cls.name }}
          @if (v.subclass) {
            ({{ v.subclass.name }})
          }
          · Level {{ v.level }} · {{ v.birthsign.name }}
        </p>
      </div>
      <dl class="stats">
        <div>
          <dt>Proficiency</dt>
          <dd>{{ bonus(v.proficiencyBonus) }}</dd>
        </div>
        <div>
          <dt>Movement</dt>
          <dd>{{ v.movement }} ft</dd>
        </div>
        <div>
          <dt>Fatigue</dt>
          <dd>
            {{ v.fatigueBand }}
            @if (v.fatigueMod !== null) {
              <span class="muted">({{ bonus(v.fatigueMod) }})</span>
            }
          </dd>
        </div>
      </dl>
      <p class="save" role="status">
        @switch (store.saveState()) {
          @case ('saving') {
            Saving…
          }
          @case ('saved') {
            <span class="saved">Saved</span>
          }
          @case ('error') {
            <span class="error">Couldn't save, retrying</span>
            @if (store.saveError(); as reason) {
              <span class="error-detail">{{ reason }}</span>
            }
          }
        }
      </p>
    </header>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .bar {
      @include bevel-border;
      @include panel-surface;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2 $space-6;
      padding: $space-3 $space-4;
    }
    .identity {
      flex: 1 1 16rem;
    }
    h1 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .who {
      margin: 0;
      color: $color-text-muted;
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2 $space-6;
      margin: 0;
      div {
        text-align: center;
      }
    }
    dt {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    dd {
      margin: 0;
      font-family: $font-heading;
      font-size: 1.25rem;
      color: $color-heading;
    }
    .muted {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .save {
      min-width: 9rem;
      margin: 0;
      font-size: $font-size-small;
      text-align: right;
    }
    .saved {
      color: $color-success-text;
    }
    .error {
      color: $color-error-text;
    }
    .error-detail {
      display: block;
      max-width: 22rem;
      margin-left: auto;
      color: $color-error-text;
    }
  `,
})
export class SheetHeader {
  protected readonly store = inject(SheetStore);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly bonus = formatBonus;
}
