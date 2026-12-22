import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface CoatOption {
  /** The weapon's inventory document id. */
  key: string;
  label: string;
}

interface CoatDialogData {
  poisonName: string;
  /** "DC 12, an action". */
  summary: string;
  options: CoatOption[];
}

/**
 * Picks the equipped melee weapon a poison coats (Armory, Poisons). The poison stays on it
 * until it hits, until 10 rounds pass, or until it is wiped or sheathed.
 */
@Component({
  selector: 'app-coat-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); choose()">
      <h2 id="coat-title">Apply {{ data.poisonName }}</h2>
      <p class="hint">
        {{ data.summary }}. The poison stays on the weapon until it hits, until 10 rounds pass, or
        until you wipe or sheathe the weapon. One poison at a time.
      </p>
      <fieldset>
        <legend>Weapon to coat</legend>
        @for (o of data.options; track o.key; let first = $first) {
          <label class="option">
            <input
              type="radio"
              name="coat-weapon"
              [value]="o.key"
              [checked]="o.key === selected()"
              [attr.id]="first ? 'coat-first' : null"
              (change)="selected.set(o.key)"
            />
            {{ o.label }}
          </label>
        }
      </fieldset>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary">Coat</button>
      </div>
    </form>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(28rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
    }
    .hint {
      color: $color-text-muted;
    }
    fieldset {
      margin: 0 0 $space-4;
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
      align-items: center;
      min-height: $touch-target-compact;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
    }
  `,
})
export class CoatDialog {
  protected readonly data = inject<CoatDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<string | null>>(DialogRef);
  protected readonly selected = signal(this.data.options[0]?.key ?? '');

  protected choose(): void {
    this.ref.close(this.selected() || null);
  }
}

/** Opens the picker (a CDK dialog: focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class CoatDialogService {
  private readonly dialog = inject(Dialog);

  async pick(data: CoatDialogData): Promise<string | null> {
    const ref = this.dialog.open<string | null>(CoatDialog, {
      data,
      ariaLabelledBy: 'coat-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#coat-first',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
