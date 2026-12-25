import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, Injectable, OnInit, Signal, signal } from '@angular/core';
import { JoinActions } from '../../../campaigns/join-actions';
import { reportWriteError } from '../../../core/firestore-errors';
import { JoinPreview } from '../../../models';
import { CampaignPreview } from '../../../shared/campaign-preview/campaign-preview';
import { ConfirmService } from '../../../shared/confirm-dialog/confirm-dialog';
import { CampaignMembership } from '../campaign-membership';

export interface CampaignDialogData {
  membership: CampaignMembership;
  characterName: string;
  characterLevel: number;
  /** Trades with the other players: how many wait for an answer, and opening them. */
  trades?: { waiting: Signal<number>; open: () => void };
  /** A code to look up straight away (an invite, or a request refused after creation). */
  code?: string;
}

/**
 * The header's campaign button opens this: asking to join with a code (preview, then Send
 * request), a pending request (Cancel request), or the campaign the character is in
 * (description, table rules, Leave campaign).
 */
@Component({
  selector: 'app-campaign-dialog',
  imports: [CampaignPreview],
  template: `
    @let state = data.membership.state();
    <div class="dialog">
      <h2 id="campaign-dialog-title">
        @switch (state.kind) {
          @case ('member') {
            {{ state.campaign?.name ?? 'Campaign' }}
          }
          @case ('pending') {
            Request sent
          }
          @default {
            Join a campaign
          }
        }
      </h2>

      @switch (state.kind) {
        @case ('loading') {
          <p role="status">Loading…</p>
        }
        @case ('member') {
          @if (memberInfo(); as info) {
            <app-campaign-preview
              [campaign]="info"
              [showName]="false"
              [characterLevel]="data.characterLevel"
            />
          } @else {
            <p class="muted">Couldn't load the campaign's details.</p>
          }
        }
        @case ('pending') {
          <p>
            {{ data.characterName }} asked to join
            <strong>{{ state.request.campaignName }}</strong>. The DM accepts or declines it; the
            answer shows on this sheet and in the Journal.
          </p>
        }
        @case ('none') {
          <form class="code-form" (submit)="$event.preventDefault(); look()">
            <div class="field">
              <label for="campaign-code">Join code</label>
              <input
                id="campaign-code"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                maxlength="9"
                placeholder="e.g. ABC 234"
                [value]="typed()"
                (input)="typed.set($any($event.target).value)"
                [attr.aria-invalid]="!!codeProblem()"
                [attr.aria-describedby]="codeProblem() ? 'campaign-code-error' : null"
              />
            </div>
            <button type="submit" class="button" [disabled]="looking()">
              {{ looking() ? 'Looking up…' : 'Look up' }}
            </button>
          </form>
          @if (codeProblem(); as p) {
            <p class="field-error" id="campaign-code-error" role="alert">{{ p }}</p>
          }
          @if (found(); as f) {
            <div class="found">
              <app-campaign-preview [campaign]="f.preview" [characterLevel]="data.characterLevel" />
            </div>
          }
        }
      }

      @if (data.membership.error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }

      <div class="actions">
        <button type="button" class="button dialog-close" (click)="ref.close()">Close</button>
        @switch (state.kind) {
          @case ('member') {
            @if (data.trades; as t) {
              <button type="button" class="button-primary trade" (click)="trade()">
                Trade
                @if (t.waiting(); as n) {
                  <span class="badge"
                    >{{ n
                    }}<span class="visually-hidden">
                      {{ n === 1 ? 'needs' : 'need' }} your answer</span
                    ></span
                  >
                }
              </button>
            }
            <button
              type="button"
              class="button-danger"
              [disabled]="data.membership.busy()"
              (click)="leave()"
            >
              {{ data.membership.busy() ? 'Leaving…' : 'Leave campaign' }}
            </button>
          }
          @case ('pending') {
            <button
              type="button"
              class="button"
              [disabled]="data.membership.busy()"
              (click)="cancel()"
            >
              {{ data.membership.busy() ? 'Cancelling…' : 'Cancel request' }}
            </button>
          }
          @case ('none') {
            @if (found() && !found()!.refused) {
              <button
                type="button"
                class="button-primary"
                [disabled]="data.membership.busy()"
                (click)="send()"
              >
                {{ data.membership.busy() ? 'Sending…' : 'Send request' }}
              </button>
            }
          }
        }
      </div>
    </div>
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    .dialog {
      @include bevel-border;
      @include panel-surface;
      width: min(34rem, calc(100vw - #{$space-8}));
      max-height: calc(100dvh - #{$space-8});
      position: relative;
      overflow-y: auto;
      padding: $space-6;
    }
    h2 {
      margin-top: 0;
      overflow-wrap: anywhere;
    }
    .code-form {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: $space-2 $space-3;
    }
    .code-form .field {
      flex: 1 1 10rem;
    }
    .code-form input {
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }
    .found {
      margin-top: $space-4;
    }
    .muted {
      color: $color-text-muted;
    }
    .trade {
      gap: $space-2;
    }
    .badge {
      min-width: 1.25rem;
      padding: 0 $space-1;
      border-radius: 999px;
      background: $color-brass;
      color: $color-page;
      text-align: center;
    }
    .error {
      color: $color-error-text;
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
export class CampaignDialog implements OnInit {
  protected readonly data = inject<CampaignDialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<void>>(DialogRef);
  private readonly actions = inject(JoinActions);
  private readonly confirm = inject(ConfirmService);

  protected readonly typed = signal(this.data.code ?? '');
  protected readonly looking = signal(false);
  protected readonly codeProblem = signal<string | null>(null);
  protected readonly found = signal<{ code: string; preview: JoinPreview; refused: boolean } | null>(
    null,
  );

  protected readonly memberInfo = computed(() => {
    const state = this.data.membership.state();
    const c = state.kind === 'member' ? state.campaign : null;
    return c ? { ...c, playerCount: Object.keys(c.members).length } : null;
  });

  ngOnInit(): void {
    this.data.membership.error.set(null);
    if (this.data.code) void this.look();
  }

  protected async look(): Promise<void> {
    this.looking.set(true);
    this.codeProblem.set(null);
    this.found.set(null);
    try {
      const { code, preview, problem } = await this.actions.lookUp(this.typed());
      const refused = problem ?? (preview && (await this.data.membership.joinProblem(preview)));
      if (preview) this.found.set({ code, preview, refused: !!refused });
      if (refused) this.codeProblem.set(refused);
    } catch (error) {
      this.codeProblem.set(
        `Couldn't look the code up: ${reportWriteError('Looking up a join code', error)}`,
      );
    } finally {
      this.looking.set(false);
    }
  }

  protected async send(): Promise<void> {
    const f = this.found();
    if (!f) return;
    const problem = await this.data.membership.send(f.code);
    if (!problem) this.found.set(null);
  }

  protected async cancel(): Promise<void> {
    await this.data.membership.cancel();
  }

  /** The trades take this dialog's place (its focus goes back to the campaign button first). */
  protected trade(): void {
    this.ref.closed.subscribe(() => this.data.trades?.open());
    this.ref.close();
  }

  protected async leave(): Promise<void> {
    const state = this.data.membership.state();
    const name = state.kind === 'member' ? (state.campaign?.name ?? 'the campaign') : '';
    const ok = await this.confirm.ask({
      title: `Leave ${name}?`,
      message: `${this.data.characterName} leaves the campaign. To come back, ask to join again with the campaign's code.`,
      confirmLabel: 'Leave campaign',
      cancelLabel: 'Stay',
    });
    if (!ok) return;
    const problem = await this.data.membership.leave();
    if (!problem) this.ref.close();
  }
}

/** Opens the campaign dialog. */
@Injectable({ providedIn: 'root' })
export class CampaignDialogService {
  private readonly dialog = inject(Dialog);

  open(data: CampaignDialogData): void {
    this.dialog.open<void>(CampaignDialog, {
      data,
      ariaLabelledBy: 'campaign-dialog-title',
      backdropClass: 'app-dialog-backdrop',
      autoFocus: data.code ? '.dialog-close' : 'first-tabbable',
    });
  }
}
