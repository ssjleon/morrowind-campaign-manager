import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface RechargeOption {
  key: string;
  label: string;
}

interface RechargeDialogData {
  gemName: string;
  soul: number;
  options: RechargeOption[];
}

/**
 * Picks the enchanted item a filled soul gem recharges. Recharging is an action and a
 * DC 10 Enchant check; the gem is used up either way (except Azura's Star).
 */
@Component({
  selector: 'app-recharge-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); choose()">
      <h2 id="recharge-title">Recharge with {{ data.gemName }}</h2>
      <p class="hint">
        Soul {{ data.soul }}. An action and a DC 10 Enchant check: on a success the item regains
        charge equal to the soul. Either way the gem is used up (except Azura's Star).
      </p>
      <fieldset>
        <legend>Item to recharge</legend>
        @for (o of data.options; track o.key; let first = $first) {
          <label class="option">
            <input
              type="radio"
              name="recharge-item"
              [value]="o.key"
              [checked]="o.key === selected()"
              [attr.id]="first ? 'recharge-first' : null"
              (change)="selected.set(o.key)"
            />
            {{ o.label }}
          </label>
        }
      </fieldset>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary">Recharge</button>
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
export class RechargeDialog {
  protected readonly data = inject<RechargeDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<string | null>>(DialogRef);
  protected readonly selected = signal(this.data.options[0]?.key ?? '');

  protected choose(): void {
    this.ref.close(this.selected() || null);
  }
}

/** Opens the picker (a CDK dialog: focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class RechargeDialogService {
  private readonly dialog = inject(Dialog);

  async pick(data: RechargeDialogData): Promise<string | null> {
    const ref = this.dialog.open<string | null>(RechargeDialog, {
      data,
      ariaLabelledBy: 'recharge-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#recharge-first',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
