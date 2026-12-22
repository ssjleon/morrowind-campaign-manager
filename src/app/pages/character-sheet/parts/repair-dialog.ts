import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface RepairOption {
  key: string;
  label: string;
}

export interface RepairDialogData {
  items: RepairOption[];
  tools: RepairOption[];
  /** The row it was opened from, already picked. */
  item: string | null;
  tool: string | null;
  /** "Takes an action", "Takes a bonus action (Stronghold Smith)". */
  action: string;
  /** Armor Training: checks never fail. */
  neverFails: string | null;
  /** Armor Training: offers the short rest option (no tool use spent). */
  shortRest: string | null;
}

export interface RepairChoice {
  item: string;
  tool: string;
  shortRest: boolean;
}

/** Picks the damaged item and the repair tool; the Armorer check follows. */
@Component({
  selector: 'app-repair-dialog',
  template: `
    <form class="dialog" (submit)="$event.preventDefault(); choose()">
      <h2 id="repair-title">Repair</h2>
      <p class="hint">
        {{ data.action }} and an Armorer check: it restores durability equal to the check × the
        tool's multiplier.
        {{
          data.neverFails
            ? data.neverFails + ': the check never fails.'
            : 'A check of 9 or less restores nothing.'
        }}
        Each attempt spends one use of the tool.
      </p>
      <label for="repair-item">Item to repair</label>
      <select id="repair-item" (change)="item.set($any($event.target).value)">
        @for (o of data.items; track o.key) {
          <option [value]="o.key" [selected]="o.key === item()">{{ o.label }}</option>
        }
      </select>
      <label for="repair-tool">Repair tool</label>
      <select id="repair-tool" (change)="tool.set($any($event.target).value)">
        @for (o of data.tools; track o.key) {
          <option [value]="o.key" [selected]="o.key === tool()">{{ o.label }}</option>
        }
      </select>
      @if (data.shortRest; as feature) {
        <label class="check">
          <input
            type="checkbox"
            [checked]="shortRest()"
            (change)="shortRest.set($any($event.target).checked)"
          />
          Repairing during a short rest (no use spent, {{ feature }})
        </label>
      }
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary">Roll Armorer check</button>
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
    select {
      width: 100%;
      margin-bottom: $space-3;
    }
    .check {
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
      margin-top: $space-4;
    }
  `,
})
export class RepairDialog {
  protected readonly data = inject<RepairDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<RepairChoice | null>>(DialogRef);
  protected readonly item = signal(this.data.item ?? this.data.items[0]?.key ?? '');
  protected readonly tool = signal(this.data.tool ?? this.data.tools[0]?.key ?? '');
  protected readonly shortRest = signal(false);

  protected choose(): void {
    this.ref.close({ item: this.item(), tool: this.tool(), shortRest: this.shortRest() });
  }
}

/** Opens the picker (a CDK dialog: focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class RepairDialogService {
  private readonly dialog = inject(Dialog);

  async pick(data: RepairDialogData): Promise<RepairChoice | null> {
    const ref = this.dialog.open<RepairChoice | null>(RepairDialog, {
      data,
      ariaLabelledBy: 'repair-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: data.item ? '#repair-tool' : '#repair-item',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
