import { Component, computed, effect, input, output, signal } from '@angular/core';
import {
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_NAME_MAX,
  cleanSettings,
  defaultSettings,
  MAX_PLAYERS_LIMIT,
  settingsProblems,
  TABLE_RULES_MAX,
} from '../../campaigns/campaign-settings';
import { CampaignSettings } from '../../models';

let nextId = 0;

/**
 * The campaign's fields, for creating a campaign and for its settings. Emits `save` with the
 * cleaned settings when every field is valid; otherwise shows what's wrong next to each field
 * and moves focus to the first one. `memberCount`: Max players can't go below it.
 */
@Component({
  selector: 'app-campaign-form',
  template: `
    <form (submit)="$event.preventDefault(); submit()" novalidate>
      <div class="field">
        <label [for]="id + '-name'">Name</label>
        <input
          [id]="id + '-name'"
          autocomplete="off"
          [attr.maxlength]="nameMax"
          [value]="value().name"
          (input)="set('name', text($event))"
          [attr.aria-invalid]="!!shown().name"
          [attr.aria-describedby]="shown().name ? id + '-name-error' : null"
        />
        @if (shown().name; as error) {
          <p class="field-error" [id]="id + '-name-error'">{{ error }}</p>
        }
      </div>

      <div class="field">
        <label [for]="id + '-description'">Short description</label>
        <p class="hint" [id]="id + '-description-hint'">
          The setting or premise, in a few lines. Players see it when they ask to join.
        </p>
        <textarea
          [id]="id + '-description'"
          rows="4"
          [attr.maxlength]="descriptionMax"
          [value]="value().description"
          (input)="set('description', text($event))"
          [attr.aria-invalid]="!!shown().description"
          [attr.aria-describedby]="
            id + '-description-hint ' + (shown().description ? id + '-description-error' : '')
          "
        ></textarea>
        <p class="count">{{ value().description.length }} / {{ descriptionMax }}</p>
        @if (shown().description; as error) {
          <p class="field-error" [id]="id + '-description-error'">{{ error }}</p>
        }
      </div>

      <div class="numbers">
        <div class="field">
          <label [for]="id + '-level'">Starting level</label>
          <input
            [id]="id + '-level'"
            type="number"
            inputmode="numeric"
            min="1"
            max="20"
            [value]="value().startingLevel"
            (input)="set('startingLevel', number($event))"
            [attr.aria-invalid]="!!shown().startingLevel"
            [attr.aria-describedby]="
              id + '-level-hint ' + (shown().startingLevel ? id + '-level-error' : '')
            "
          />
          <p class="hint" [id]="id + '-level-hint'">
            Shown to players; a request from another level gets a note.
          </p>
          @if (shown().startingLevel; as error) {
            <p class="field-error" [id]="id + '-level-error'">{{ error }}</p>
          }
        </div>
        <div class="field">
          <label [for]="id + '-players'">Max players</label>
          <input
            [id]="id + '-players'"
            type="number"
            inputmode="numeric"
            min="1"
            [attr.max]="playersMax"
            [value]="value().maxPlayers"
            (input)="set('maxPlayers', number($event))"
            [attr.aria-invalid]="!!shown().maxPlayers"
            [attr.aria-describedby]="
              id + '-players-hint ' + (shown().maxPlayers ? id + '-players-error' : '')
            "
          />
          <p class="hint" [id]="id + '-players-hint'">
            Characters in the campaign. Requests are refused while it's full.
          </p>
          @if (shown().maxPlayers; as error) {
            <p class="field-error" [id]="id + '-players-error'">{{ error }}</p>
          }
        </div>
      </div>

      <div class="field">
        <label [for]="id + '-rules'">Table rules</label>
        <p class="hint" [id]="id + '-rules-hint'">
          House rules and notes for your players, e.g. when spells may be bought.
        </p>
        <textarea
          [id]="id + '-rules'"
          rows="6"
          [attr.maxlength]="rulesMax"
          [value]="value().tableRules"
          (input)="set('tableRules', text($event))"
          [attr.aria-invalid]="!!shown().tableRules"
          [attr.aria-describedby]="
            id + '-rules-hint ' + (shown().tableRules ? id + '-rules-error' : '')
          "
        ></textarea>
        <p class="count">{{ value().tableRules.length }} / {{ rulesMax }}</p>
        @if (shown().tableRules; as error) {
          <p class="field-error" [id]="id + '-rules-error'">{{ error }}</p>
        }
      </div>

      <div class="actions">
        <button type="submit" class="button-primary" [disabled]="busy()">
          {{ busy() ? busyLabel() : submitLabel() }}
        </button>
        <ng-content />
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    .field {
      margin-bottom: $space-4;
    }
    textarea {
      resize: vertical;
      min-height: 6rem;
    }
    .hint,
    .count {
      margin: 0 0 $space-1;
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .count {
      margin: $space-1 0 0;
      text-align: right;
    }
    .numbers {
      display: grid;
      gap: 0 $space-4;
      @media (min-width: $breakpoint-phone) {
        grid-template-columns: 1fr 1fr;
      }
    }
    .numbers input {
      max-width: 8rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      align-items: center;
    }
  `,
})
export class CampaignForm {
  /** The values to start from (the campaign's, or the defaults). */
  readonly initial = input<CampaignSettings>(defaultSettings());
  readonly memberCount = input(0);
  readonly submitLabel = input('Save');
  readonly busyLabel = input('Saving…');
  readonly busy = input(false);
  readonly save = output<CampaignSettings>();

  protected readonly id = `campaign-form-${nextId++}`;
  protected readonly nameMax = CAMPAIGN_NAME_MAX;
  protected readonly descriptionMax = CAMPAIGN_DESCRIPTION_MAX;
  protected readonly rulesMax = TABLE_RULES_MAX;
  protected readonly playersMax = MAX_PLAYERS_LIMIT;

  protected readonly value = signal<CampaignSettings>(defaultSettings());
  /** Errors show after the first Save, then update as the DM types. */
  private readonly tried = signal(false);
  private readonly problems = computed(() => settingsProblems(this.value(), this.memberCount()));
  protected readonly shown = computed(() => (this.tried() ? this.problems() : {}));

  constructor() {
    // Starts again from new initial values (the campaign changed, or was saved).
    effect(() => {
      this.value.set({ ...this.initial() });
      this.tried.set(false);
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected number(event: Event): number {
    const raw = (event.target as HTMLInputElement).value;
    return raw === '' ? NaN : Number(raw);
  }

  protected set<K extends keyof CampaignSettings>(key: K, value: CampaignSettings[K]): void {
    this.value.update((v) => ({ ...v, [key]: value }));
  }

  protected submit(): void {
    this.tried.set(true);
    const problems = this.problems();
    const first = (['name', 'description', 'startingLevel', 'maxPlayers', 'tableRules'] as const)
      .map((k) => [k, problems[k]] as const)
      .find(([, p]) => p);
    if (first) {
      const suffix = {
        name: 'name',
        description: 'description',
        startingLevel: 'level',
        maxPlayers: 'players',
        tableRules: 'rules',
      }[first[0]];
      document.getElementById(`${this.id}-${suffix}`)?.focus();
      return;
    }
    this.save.emit(cleanSettings(this.value()));
  }
}
