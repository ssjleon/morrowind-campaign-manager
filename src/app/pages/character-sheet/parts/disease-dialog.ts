import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AttributeId, DiseaseId, DiseaseKind } from '../../../models';
import {
  attributeLabel,
  DISEASE_KIND_LABEL,
  diseaseInfo,
  DISEASES,
  DRAINED,
} from '../../../rules/diseases';
import { DISEASE_NAME_MAX, DiseaseInput } from '../logic/actions';

/** The disease, and the DC of the save rolled first (null: added without a save). */
export interface DiseaseRequest extends DiseaseInput {
  dc: number | null;
}

interface DiseaseDialogData {
  /** Why this disease can't be added, or null. */
  check: (input: DiseaseInput) => string | null;
}

const KINDS: DiseaseKind[] = ['common', 'blight', 'corprus', 'lycanthropy'];
const ATTRIBUTES: AttributeId[] = [
  'strength',
  'intelligence',
  'willpower',
  'agility',
  'speed',
  'endurance',
  'personality',
  'luck',
];

const HINT: Record<DiseaseKind, string> = {
  common: 'Drains one attribute by 1d4 after your next long rest, until cured.',
  blight:
    'Drains two attributes by 1d4 each after your next long rest, with disadvantage on Endurance checks, until cured.',
  corprus:
    'From your next long rest: Strength and Endurance +2, but Intelligence, Agility, Speed and Personality lose 2 at every long rest.',
  lycanthropy: 'Unless cured within three days, you become a werewolf on the next night.',
};

/**
 * "Add disease": which one, the attributes it drains when the book doesn't name them, and the
 * DC of the Endurance save (left empty: the disease is added without a save).
 */
@Component({
  selector: 'app-disease-dialog',
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); submit()">
      <h2 id="disease-title">Add disease</h2>
      <div class="field">
        <label for="disease-kind">Disease</label>
        <select id="disease-kind" (change)="pick($any($event.target).value)">
          @for (g of groups; track g.kind) {
            <optgroup [label]="g.label">
              @for (d of g.diseases; track d.id) {
                <option [value]="d.id">{{ d.name }}</option>
              }
            </optgroup>
          }
        </select>
        <p class="hint">{{ hint() }}</p>
      </div>
      @if (other()) {
        <div class="field">
          <label for="disease-name">Its name</label>
          <input
            id="disease-name"
            type="text"
            [maxLength]="nameMax"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
          />
        </div>
      }
      @if (info().attribute; as a) {
        <p>Drains {{ label(a) }}.</p>
      } @else {
        @for (n of slots(); track n) {
          <div class="field">
            <label [attr.for]="'disease-attribute-' + n">
              {{ slots().length > 1 ? 'Attribute ' + (n + 1) : 'Attribute' }} it drains
            </label>
            <select
              [id]="'disease-attribute-' + n"
              (change)="setAttribute(n, $any($event.target).value)"
            >
              <option value="">Pick an attribute</option>
              @for (a of attributes; track a) {
                <option [value]="a" [selected]="picked()[n] === a">{{ label(a) }}</option>
              }
            </select>
          </div>
        }
      }
      <div class="field">
        <label for="disease-dc">DC of the Endurance save (optional)</label>
        <input
          id="disease-dc"
          type="number"
          inputmode="numeric"
          min="1"
          max="40"
          step="1"
          [value]="dc()"
          (input)="dc.set($any($event.target).value)"
        />
        <p class="hint">Your DM tells you the DC. Leave it empty to add the disease at once.</p>
      </div>
      @if (error(); as message) {
        <p class="field-error" role="alert">{{ message }}</p>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close()">Cancel</button>
        <button type="submit" class="button-primary">
          {{ dc().trim() ? 'Roll the save' : 'Add without a save' }}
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
      width: min(26rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
    }
    .hint {
      margin: 0;
      color: $color-text-muted;
      font-size: $font-size-small;
    }
    .field {
      display: grid;
      gap: $space-1;
      margin-bottom: $space-4;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
    }
  `,
})
export class DiseaseDialog {
  protected readonly data = inject<DiseaseDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<DiseaseRequest>>(DialogRef);
  protected readonly nameMax = DISEASE_NAME_MAX;
  protected readonly attributes = ATTRIBUTES;
  protected readonly label = attributeLabel;
  protected readonly groups = KINDS.map((kind) => ({
    kind,
    label: DISEASE_KIND_LABEL[kind],
    diseases: DISEASES.filter((d) => d.kind === kind),
  }));

  protected readonly disease = signal<DiseaseId>('witbane');
  protected readonly name = signal('');
  protected readonly picked = signal<(AttributeId | '')[]>(['', '']);
  protected readonly dc = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly info = computed(() => diseaseInfo(this.disease()));
  protected readonly hint = computed(() => HINT[this.info().kind]);
  protected readonly other = computed(
    () => this.disease() === 'other-common' || this.disease() === 'other-blight',
  );
  protected readonly slots = computed(() =>
    Array.from({ length: DRAINED[this.info().kind] }, (_, i) => i),
  );

  protected pick(id: DiseaseId): void {
    this.disease.set(id);
    this.error.set(null);
  }

  protected setAttribute(slot: number, value: AttributeId | ''): void {
    this.picked.update((all) => all.map((a, i) => (i === slot ? value : a)));
  }

  protected submit(): void {
    const text = this.dc().trim();
    const dc = text ? Number(text) : null;
    const input: DiseaseInput = {
      disease: this.disease(),
      ...(this.other() ? { name: this.name() } : {}),
      attributes: this.slots().flatMap((n) => this.picked()[n] || []),
    };
    const problem =
      this.data.check(input) ??
      (dc !== null && !(Number.isInteger(dc) && dc >= 1 && dc <= 40)
        ? 'The DC is a whole number from 1 to 40'
        : null);
    if (problem) this.error.set(problem);
    else this.ref.close({ ...input, dc });
  }
}

/** Opens the form (a CDK dialog: focus trapped, Escape cancels); null when cancelled. */
@Injectable({ providedIn: 'root' })
export class DiseaseDialogService {
  private readonly dialog = inject(Dialog);

  async open(data: DiseaseDialogData): Promise<DiseaseRequest | null> {
    const ref = this.dialog.open<DiseaseRequest>(DiseaseDialog, {
      data,
      ariaLabelledBy: 'disease-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#disease-kind',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
