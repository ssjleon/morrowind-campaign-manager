import { Component, computed, inject, input, output } from '@angular/core';
import { RaceKey, SEXES, splitRaceKey, withRaceKey } from '../campaigns/npc-race';
import { Sex } from '../models';
import { BestiaryService } from './bestiary.service';

/**
 * The race and sex of an NPC template (Bestiary, "Adding a race"): "Any race" (the template as
 * printed) or one of the ten, then male or female. They are part of the Bestiary key, so it takes
 * a key and emits the changed one. Shows nothing for creatures and named NPCs.
 */
@Component({
  selector: 'app-race-select',
  template: `
    @if (template()) {
      <label>
        <span
          >Race<span class="visually-hidden"> of {{ of() }}</span></span
        >
        <select class="race" (change)="setRace($any($event.target).value)">
          <option value="" [selected]="!race()">Any race</option>
          @for (r of bestiary.races(); track r.id) {
            <option [value]="r.id" [selected]="r.id === race()?.raceId">{{ r.name }}</option>
          }
        </select>
      </label>
      @if (race(); as chosen) {
        <label>
          <span
            >Sex<span class="visually-hidden"> of {{ of() }}</span></span
          >
          <select class="sex" (change)="setSex($any($event.target).value)">
            @for (s of sexes; track s) {
              <option [value]="s" [selected]="s === chosen.sex">
                {{ s === 'male' ? 'Male' : 'Female' }}
              </option>
            }
          </select>
        </label>
      }
    }
  `,
  styles: `
    @use 'tokens' as *;

    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: $space-2;
    }

    :host:empty {
      display: none;
    }

    label {
      display: inline-flex;
      flex-direction: column;
      font-size: $font-size-small;
    }
  `,
})
export class RaceSelect {
  protected readonly bestiary = inject(BestiaryService);
  protected readonly sexes = SEXES;

  /** The Bestiary key, with or without a race. */
  readonly key = input.required<string>();
  /** The template's name, for screen readers ("Race of Guard"). */
  readonly of = input.required<string>();
  readonly keyChange = output<string>();

  protected readonly template = computed(() => this.key().startsWith('npc:'));
  protected readonly race = computed(() => splitRaceKey(this.key()).race);

  protected setRace(raceId: string): void {
    this.emit(raceId ? { raceId, sex: this.race()?.sex ?? 'male' } : null);
  }

  protected setSex(sex: Sex): void {
    this.emit({ raceId: this.race()!.raceId, sex });
  }

  private emit(race: RaceKey | null): void {
    this.keyChange.emit(withRaceKey(this.key(), race));
  }
}
