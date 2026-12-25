import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SpellLevel } from '../../../models';
import {
  DCSource,
  dcOfSource,
  LEVELS_OF_TRAPS,
  ThiefJob,
  trapDC,
} from '../../../rules/thieves-tools';

export interface ThiefDialogData {
  job: ThiefJob;
  /** "Master's Lockpick, +2, 14 of 25 uses left". */
  tool: string;
  /** "An action", "A bonus action (Light Fingers)". */
  action: string;
  /** Light Fingers: a success spends no use. */
  keepsUse: boolean;
}

export interface ThiefChoice {
  /** null: none given, the DM says whether it worked. */
  dc: number | null;
}

type From = DCSource['from'];

/** The optional DC of a lock or a trap; the Security check follows. */
@Component({
  selector: 'app-thief-dialog',
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); roll()">
      <h2 id="thief-title">{{ lock ? 'Pick a lock' : 'Disarm a trap' }}</h2>
      <p class="hint">
        {{ data.tool }}. {{ data.action }} and a Security check with the tool's bonus.
        {{
          data.keepsUse
            ? 'Only a failure spends a use (Light Fingers).'
            : 'Each try spends one use, whether it works or not.'
        }}
        @if (!lock) {
          Failing by 5 or more sets the trap off on you.
        }
      </p>
      <label for="thief-from">DC</label>
      <select id="thief-from" (change)="from.set($any($event.target).value)">
        <option value="none">I don't know it: the DM says if it worked</option>
        <option value="typed">Type the DC</option>
        @if (lock) {
          <option value="lock">From the lock's level</option>
        } @else {
          <option value="trap">From the trap's spell level</option>
        }
      </select>
      @switch (from()) {
        @case ('trap') {
          <label for="thief-level">The trap's spell</label>
          <select id="thief-level" (change)="trap.set($any($event.target).value)">
            @for (l of levels; track l) {
              <option [value]="l" [selected]="l === trap()">{{ l }}, DC {{ dcOf(l) }}</option>
            }
          </select>
        }
        @case ('none') {}
        @default {
          <label for="thief-number">{{ from() === 'lock' ? 'Lock level (1-100)' : 'DC' }}</label>
          <input
            id="thief-number"
            type="number"
            inputmode="numeric"
            min="1"
            step="1"
            [max]="from() === 'lock' ? 100 : 40"
            [value]="text()"
            aria-describedby="thief-status"
            (input)="text.set($any($event.target).value)"
          />
        }
      }
      <p id="thief-status" class="status" role="status">{{ status() }}</p>
      <div class="actions">
        <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
        <button type="submit" class="button-primary" [disabled]="!!problem()">
          Roll Security check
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
    input {
      width: 7rem;
    }
    .status {
      min-height: 1.5em;
      margin: $space-2 0 $space-4;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: $space-2;
    }
  `,
})
export class ThiefDialog {
  protected readonly data = inject<ThiefDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<ThiefChoice | null>>(DialogRef);
  protected readonly lock = this.data.job === 'lock';
  protected readonly levels = LEVELS_OF_TRAPS;
  protected readonly dcOf = trapDC;
  protected readonly from = signal<From>('none');
  protected readonly text = signal('');
  protected readonly trap = signal<SpellLevel>('Novice');

  private readonly result = computed(() => {
    const text = String(this.text()).trim();
    const n = text === '' ? NaN : Number(text);
    const from = this.from();
    return dcOfSource(
      from === 'typed'
        ? { from, dc: n }
        : from === 'lock'
          ? { from, level: n }
          : from === 'trap'
            ? { from, level: this.trap() }
            : { from: 'none' },
    );
  });
  protected readonly problem = computed(() => {
    const r = this.result();
    return 'problem' in r ? r.problem : null;
  });
  protected readonly status = computed(() => {
    const r = this.result();
    return 'problem' in r ? r.problem : r.dc === null ? '' : `DC ${r.dc}`;
  });

  protected roll(): void {
    const r = this.result();
    if (!('problem' in r)) this.ref.close(r);
  }
}

/** Opens it (a CDK dialog: focus trapped, Escape cancels). Null when cancelled. */
@Injectable({ providedIn: 'root' })
export class ThiefDialogService {
  private readonly dialog = inject(Dialog);

  async ask(data: ThiefDialogData): Promise<ThiefChoice | null> {
    const ref = this.dialog.open<ThiefChoice | null>(ThiefDialog, {
      data,
      ariaLabelledBy: 'thief-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#thief-from',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
