import { reportWriteError } from '../../core/firestore-errors';
import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthBackend } from '../../core/auth-backend';
import { authErrorCode, authErrorMessage } from '../../core/auth-errors';
import { AuthService } from '../../core/auth.service';
import { NoticeService } from '../../core/notice.service';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { CustomItemBackend } from '../../services/custom-item-backend';
import { PreparedBackend } from '../../services/prepared-backend';

/**
 * Firebase only lets an account be deleted within about 5 minutes of signing in. Older
 * sign-ins are asked to sign in again before anything is deleted.
 */
export const RECENT_SIGN_IN_MS = 5 * 60_000;

export const ACCOUNT_DELETED_NOTICE = 'Your account was deleted.';

/** The clock, swapped in tests. */
export const DELETION_NOW = new InjectionToken<() => number>('DELETION_NOW', {
  providedIn: 'root',
  factory: () => Date.now,
});

export type ReauthMethod = 'password' | 'google';

export type DeletionState =
  | { kind: 'idle' }
  | { kind: 'working'; step: string }
  | { kind: 'needsReauth'; method: ReauthMethod; error: string | null }
  | { kind: 'error'; message: string }
  | { kind: 'done' };

/**
 * Deletes everything the signed-in user owns, then the account itself, in this order:
 *
 * 1. their characters, each with its inventory and log (each leaves its campaign first);
 * 2. the campaigns they run, each with its join code, its characters released (their players
 *    are told; nothing about those characters is deleted), prepared encounters and offers;
 * 3. their libraries: users/{uid}/encounters, then users/{uid}/customItems. Steps 1 to 3 only for verified emails:
 *    others can't have characters, campaigns or a library, and the rules would refuse them;
 * 4. their profile, users/{uid};
 * 5. the Firebase Auth user (which also signs them out).
 *
 * Every step can be repeated safely, so after a failure or a new sign-in the whole thing
 * simply runs again. The account goes last: if it went first, the data could no longer be
 * deleted (the rules need a signed-in owner).
 *
 * Anything the user owns that is added later must be deleted here too (CLAUDE.md, Data).
 *
 * Provided by the account page; tests use fake backends.
 */
@Injectable()
export class AccountDeletion {
  private readonly auth = inject(AuthService);
  private readonly authBackend = inject(AuthBackend);
  private readonly characters = inject(CharacterBackend);
  private readonly campaigns = inject(CampaignBackend);
  private readonly prepared = inject(PreparedBackend);
  private readonly customItems = inject(CustomItemBackend);
  private readonly notice = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly now = inject(DELETION_NOW);

  readonly state = signal<DeletionState>({ kind: 'idle' });

  /** Email accounts confirm their password; Google accounts use the Google popup. */
  reauthMethod(): ReauthMethod {
    return this.authBackend.providerIds().includes('password') ? 'password' : 'google';
  }

  async deleteAccount(): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    try {
      this.state.set({ kind: 'working', step: 'Checking your sign-in…' });
      const signedInAt = await this.authBackend.authTime();
      if (this.now() - signedInAt.getTime() > RECENT_SIGN_IN_MS) {
        this.askToSignInAgain(null);
        return;
      }

      if (user.emailVerified) {
        this.state.set({ kind: 'working', step: 'Deleting your characters…' });
        for (const character of await this.characters.listMine(user.uid)) {
          await this.characters.deleteCharacter(character);
        }
        this.state.set({ kind: 'working', step: 'Deleting the campaigns you run…' });
        for (const campaign of await this.campaigns.listMine(user.uid)) {
          await this.campaigns.deleteCampaign(campaign.id);
        }
        this.state.set({ kind: 'working', step: 'Deleting your encounter library…' });
        await this.prepared.deleteAll({ uid: user.uid });
        this.state.set({ kind: 'working', step: 'Deleting your custom items…' });
        await this.customItems.deleteAll(user.uid);
      }

      this.state.set({ kind: 'working', step: 'Deleting your profile…' });
      await this.authBackend.deleteProfile(user.uid);

      this.state.set({ kind: 'working', step: 'Deleting your account…' });
      await this.authBackend.deleteCurrentUser();
    } catch (error) {
      if (authErrorCode(error) === 'auth/requires-recent-login') {
        this.askToSignInAgain(null);
      } else {
        const reason = reportWriteError('Deleting the account', error);
        this.state.set({
          kind: 'error',
          message:
            `Couldn't finish deleting your account: ${reason} Try again: ` +
            'anything already deleted stays deleted, and the rest will be.',
        });
      }
      return;
    }

    this.state.set({ kind: 'done' });
    this.auth.clearUser();
    this.notice.show(ACCOUNT_DELETED_NOTICE);
    await this.router.navigateByUrl('/');
  }

  /** Signs in again (password or Google popup), then runs the deletion again. */
  async signInAgainAndDelete(password = ''): Promise<void> {
    const method = this.reauthMethod();
    this.state.set({ kind: 'working', step: 'Checking it’s you…' });
    try {
      if (method === 'password') await this.authBackend.reauthenticateWithPassword(password);
      else await this.authBackend.reauthenticateWithGoogle();
    } catch (error) {
      // A closed Google popup gives no message (null): just offer the button again.
      this.askToSignInAgain(authErrorMessage(error));
      return;
    }
    await this.deleteAccount();
  }

  cancel(): void {
    this.state.set({ kind: 'idle' });
  }

  private askToSignInAgain(error: string | null): void {
    this.state.set({ kind: 'needsReauth', method: this.reauthMethod(), error });
  }
}
