import {
  afterNextRender,
  Component,
  computed,
  inject,
  Injector,
  resource,
  signal,
} from '@angular/core';
import { AuthService } from '../../core/auth.service';
import { CharacterBackend } from '../../services/character-backend';
import { matchesRequiredText } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { AccountDeletion } from './account-deletion';

/** What the user types to confirm deleting their account. */
export const DELETE_WORD = 'DELETE';

/**
 * The signed-in user's account: who they are, and "Delete my account". Open to unverified
 * accounts too (authGuard only), so anyone can delete theirs. A plain page, no background.
 */
@Component({
  selector: 'app-account',
  imports: [Panel],
  providers: [AccountDeletion],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  private readonly characterBackend = inject(CharacterBackend);
  protected readonly deletion = inject(AccountDeletion);
  private readonly injector = inject(Injector);

  protected readonly deleteWord = DELETE_WORD;
  protected readonly typed = signal('');
  protected readonly confirmed = computed(() => matchesRequiredText(this.typed(), DELETE_WORD));
  protected readonly password = signal('');
  protected readonly working = computed(() => this.deletion.state().kind === 'working');

  /** How many characters will go, for the list of what is deleted. */
  protected readonly characterCount = resource({
    params: () => {
      const user = this.auth.user();
      return user?.emailVerified ? { uid: user.uid } : undefined;
    },
    loader: async ({ params }) => (await this.characterBackend.listMine(params.uid)).length,
  });

  protected signInMethod(): string {
    return this.deletion.reauthMethod() === 'google' ? 'Google' : 'Email and password';
  }

  protected async deleteAccount(): Promise<void> {
    if (!this.confirmed() || this.working()) return;
    await this.deletion.deleteAccount();
    this.focusReauthIfAsked();
  }

  protected async signInAgain(): Promise<void> {
    if (this.working()) return;
    await this.deletion.signInAgainAndDelete(this.password());
    this.password.set('');
    this.focusReauthIfAsked();
  }

  protected cancel(): void {
    this.deletion.cancel();
    this.password.set('');
    afterNextRender(() => document.getElementById('delete-confirm')?.focus(), {
      injector: this.injector,
    });
  }

  /** The "Sign in again" box appears in place of the button: move the focus into it. */
  private focusReauthIfAsked(): void {
    if (this.deletion.state().kind !== 'needsReauth') return;
    afterNextRender(
      () =>
        (
          document.getElementById('reauth-password') ?? document.getElementById('reauth-heading')
        )?.focus(),
      { injector: this.injector },
    );
  }
}
