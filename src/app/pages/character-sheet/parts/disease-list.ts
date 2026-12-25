import { Component, computed, inject, signal } from '@angular/core';
import {
  ADDED_BY_MISTAKE,
  CURED_HOW,
  DISEASE_KIND_LABEL,
  DiseaseView,
  diseaseInfo,
  diseaseSaveModes,
  diseaseSaveParts,
} from '../../../rules/diseases';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { catchDisease, DiseaseInput, markCured, newDisease } from '../logic/actions';
import { newEffectId } from '../logic/spell-effects';
import { refusal, RollOutcome, SheetRoller } from '../roller';
import { SheetStore } from '../sheet-store';
import { DiseaseDialogService } from './disease-dialog';
import { RollResultDialogService } from './roll-result-dialog';

/**
 * The diseases on the character (Bestiary, "Diseases"): what each does now, what cures it,
 * "Mark as cured…" for cures that don't come from the character's own potions and spells, and
 * "Add disease…" with its optional Endurance save. The DM sees the list without the buttons.
 */
@Component({
  selector: 'app-disease-list',
  template: `
    @if (diseases().length) {
      <ul class="diseases" aria-label="Diseases">
        @for (d of diseases(); track d.id) {
          <li>
            <p class="name">
              <strong>{{ d.name }}</strong>
              @if (kindLabel[d.kind] !== d.name) {
                &ngsp;<span class="kind">{{ kindLabel[d.kind] }}</span>
              }
            </p>
            <p>{{ d.text }}</p>
            <p class="kind">{{ d.cure }}</p>
            @if (!store.readOnly()) {
              <button type="button" class="small" (click)="cure(d)">
                Mark as cured…<span class="visually-hidden"> {{ d.name }}</span>
              </button>
            }
          </li>
        }
      </ul>
    }
    @if (!store.readOnly()) {
      <button #addButton type="button" class="small add" (click)="add(addButton)">
        Add disease…
      </button>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'sheet' as *;
    .diseases {
      @include plain-list;
      display: grid;
      gap: $space-2;
      margin-bottom: $space-2;
    }
    li {
      padding: $space-2;
      border: 1px solid $color-error-border;
      border-radius: $radius;
      background: $color-panel-raised;
      font-size: $font-size-small;
      overflow-wrap: anywhere;
    }
    p {
      margin: 0 0 $space-1;
    }
    .name {
      font-size: $font-size-base;
    }
    .kind {
      @include muted-small;
    }
    .small {
      @include small-button;
    }
    .add {
      margin-bottom: $space-2;
    }
  `,
})
export class DiseaseList {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(DiseaseDialogService);
  private readonly results = inject(RollResultDialogService);

  protected readonly kindLabel = DISEASE_KIND_LABEL;
  protected readonly diseases = computed(() => this.store.view()?.diseases ?? []);
  protected readonly problem = signal<string | null>(null);

  protected async add(button: HTMLElement): Promise<void> {
    this.problem.set(null);
    const request = await this.dialog.open({
      check: (input) => {
        const made = newDisease(this.store.state()!, this.store.view()!, input, 'new');
        return 'problem' in made ? made.problem : null;
      },
    });
    if (!request) return;
    const { dc, ...input } = request;
    if (dc === null) {
      this.problem.set(this.catch(input));
      return;
    }
    const outcome = await this.save(input, dc);
    if (outcome) await this.results.show(outcome, { returnFocus: [button] });
  }

  private catch(input: DiseaseInput): string | null {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return 'The sheet is still loading';
    return this.store.apply(catchDisease(state, view, input, newEffectId()));
  }

  /** The Endurance save: a failure offers "Catch …", nothing is added before that. */
  private async save(input: DiseaseInput, dc: number): Promise<RollOutcome | null> {
    const view = this.store.view()!;
    const { kind, name: known } = diseaseInfo(input.disease);
    const name = input.name?.trim() || known;
    const endurance = view.attributes.find((a) => a.id === 'endurance')!;
    const caught = {
      label: `Catch ${name}`,
      run: (): RollOutcome => {
        const problem = this.catch(input);
        if (problem) return refusal(name, problem);
        return {
          title: name,
          total: null,
          detail: this.diseases().find((d) => d.name === name)?.text ?? '',
          critical: false,
          autoMiss: false,
          note: null,
          followUps: [],
          headline: { text: `You caught ${name}`, tone: 'failure' },
        };
      },
    };
    return this.roller.askD20({
      title: `Endurance save against ${name} (DC ${dc})`,
      parts: diseaseSaveParts(endurance.save, view.applied, kind, view.proficiencyBonus),
      modes: diseaseSaveModes(endurance.saveModes, kind),
      followUpKind: { kind: 'save', attribute: 'endurance' },
      against: {
        dc,
        success: `Success – you don't catch ${name}`,
        failure: `Failure – press "Catch ${name}" to add it`,
        onFailure: [caught],
      },
    });
  }

  protected async cure(d: DiseaseView): Promise<void> {
    this.problem.set(null);
    const how = [...CURED_HOW[d.kind], ADDED_BY_MISTAKE];
    const id = await this.confirm.choose({
      title: `What cured ${d.name}?`,
      message: `${d.cure} What it drained comes back.`,
      choices: how.map((h) => ({ ...h })),
    });
    const state = this.store.state();
    if (!id || !state) return;
    const label = id === ADDED_BY_MISTAKE.id ? null : how.find((h) => h.id === id)!.label;
    this.problem.set(this.store.apply(markCured(state, d.id, label)));
  }
}
