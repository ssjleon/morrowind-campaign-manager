import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, Injector, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BestiaryEntry } from '../../../campaigns/bestiary';
import { BestiaryPicker } from '../../../encounters/bestiary-picker';
import { BestiaryService } from '../../../encounters/bestiary.service';
import { RaceSelect } from '../../../encounters/race-select';
import { canControl, ControlRequest, CONTROLS } from '../../../rules/controlled';

/** The creature taken over and its Health now. */
export interface ControlledPick {
  entry: BestiaryEntry;
  health: number;
}

/**
 * Which creature the character takes over: the Bestiary search with only the allowed ones, an
 * NPC template's race and sex, and its current Health. Nothing is saved here.
 */
@Component({
  selector: 'app-control-dialog',
  imports: [BestiaryPicker, RaceSelect],
  template: `
    <div class="dialog">
      <h2 id="control-title" tabindex="-1">Take control: {{ request.source }}</h2>
      <p class="muted">
        {{ who }}
        @if (request.maxLevel !== null) {
          Level {{ request.maxLevel }} or lower.
        }
        @if (request.duration) {
          Lasts {{ request.duration }}: press End control when it is over.
        }
      </p>
      <app-bestiary-picker
        [allowed]="allowed"
        [selected]="base()?.key ?? null"
        (picked)="pick($event)"
      />
      <form novalidate (submit)="$event.preventDefault(); take()">
        @if (entry(); as e) {
          <h3>{{ e.name }}</h3>
          <div class="fields">
            <app-race-select [key]="e.key" [of]="base()!.name" (keyChange)="setKey($event)" />
            <label>
              Current Health
              <input
                id="control-health"
                type="number"
                inputmode="numeric"
                min="1"
                step="1"
                [max]="e.health"
                [value]="health()"
                aria-describedby="control-health-hint"
                [attr.aria-invalid]="problem() ? 'true' : null"
                (input)="health.set($any($event.target).value)"
              />
            </label>
            <span class="of">of {{ e.health }}</span>
          </div>
          <p class="muted" id="control-health-hint">Ask your DM if it's already hurt.</p>
          <p>
            If it was an enemy in the encounter, your DM should remove that enemy: it now stands
            right after you in the order.
          </p>
        }
        @if (problem(); as p) {
          <p class="field-error" role="alert">{{ p }}</p>
        }
        <div class="actions">
          <button type="button" class="button" (click)="ref.close(null)">Cancel</button>
          <button type="submit" class="button-primary">Take control</button>
        </div>
      </form>
    </div>
  `,
  styleUrl: './control-dialog.scss',
})
export class ControlDialog {
  protected readonly ref = inject<DialogRef<ControlledPick | null>>(DialogRef);
  protected readonly request = inject<ControlRequest>(DIALOG_DATA);
  private readonly bestiary = inject(BestiaryService);

  protected readonly who = CONTROLS[this.request.control].who;
  protected readonly allowed = (e: BestiaryEntry) => canControl(e, this.request);

  /** The entry picked in the search, and its key with the race chosen for it. */
  protected readonly base = signal<BestiaryEntry | null>(null);
  private readonly key = signal('');
  protected readonly entry = computed(() => this.base() && this.bestiary.entry(this.key()));
  protected readonly health = signal('');
  protected readonly problem = signal<string | null>(null);

  protected pick(entry: BestiaryEntry): void {
    this.base.set(entry);
    this.setKey(entry.key);
  }

  /** Another creature or race: its Health starts at the maximum again. */
  protected setKey(key: string): void {
    this.key.set(key);
    this.health.set(String(this.entry()?.health ?? ''));
    this.problem.set(null);
  }

  protected take(): void {
    const entry = this.entry();
    if (!entry) return this.problem.set('Pick a creature first.');
    const health = Number(this.health());
    if (!Number.isInteger(health) || health < 1 || health > entry.health) {
      return this.problem.set(`Enter its current Health, from 1 to ${entry.health}.`);
    }
    this.ref.close({ entry, health });
  }
}

/** Opens the picker (focus trapped, Escape cancels). Null when it is closed. */
@Injectable()
export class ControlDialogService {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);

  async pick(request: ControlRequest): Promise<ControlledPick | null> {
    const ref = this.dialog.open<ControlledPick | null>(ControlDialog, {
      data: request,
      injector: this.injector,
      ariaLabelledBy: 'control-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: '#control-title',
    });
    return (await firstValueFrom(ref.closed)) ?? null;
  }
}
