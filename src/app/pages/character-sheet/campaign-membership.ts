import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { JoinActions } from '../../campaigns/join-actions';
import { answerText, isPending } from '../../campaigns/join';
import { AuthService } from '../../core/auth.service';
import { reportWriteError } from '../../core/firestore-errors';
import { Campaign, Character, JoinPreview, JoinRequest, JoinRequestStatus, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { READ_ONLY_PROBLEM, SheetStore } from './sheet-store';

/** What the header's campaign button shows. */
export type MembershipState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'pending'; request: JoinRequest }
  | { kind: 'member'; campaignId: string; campaign: WithId<Campaign> | null };

/**
 * The character's campaign on the sheet (provided by the page): it watches the character's
 * join request and, while it is in a campaign, the campaign itself.
 *
 * When the DM answers (accepted, declined, removed, deleted the campaign), the answer is
 * shown on the sheet, written to the Journal and its document deleted (one batch, by the
 * player's own app: only the owner writes the journal). The character's campaignId is
 * written by the DM's batch; here only the local copy follows it (SheetStore.setCampaign).
 */
@Injectable()
export class CampaignMembership {
  private readonly store = inject(SheetStore);
  private readonly backend = inject(CampaignBackend);
  private readonly actions = inject(JoinActions);
  private readonly auth = inject(AuthService);

  /** undefined until the first snapshot. */
  readonly request = signal<JoinRequest | null | undefined>(undefined);
  /** The campaign while the character is in it; null when it can't be read. */
  readonly campaign = signal<WithId<Campaign> | null>(null);
  /** The DM's latest answer, shown under the header until dismissed. */
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  private readonly character = computed(() => this.store.character());
  private stopRequest: (() => void) | null = null;
  private stopCampaign: (() => void) | null = null;
  /** Answers already handled (a snapshot may repeat before the delete lands). */
  private readonly handled = new Set<string>();

  readonly state = computed<MembershipState>(() => {
    const character = this.character();
    const request = this.request();
    if (!character || request === undefined) return { kind: 'loading' };
    if (character.campaignId) {
      return { kind: 'member', campaignId: character.campaignId, campaign: this.campaign() };
    }
    if (isPending(request ?? null)) return { kind: 'pending', request: request! };
    return { kind: 'none' };
  });

  constructor() {
    // The request: watched once the character is loaded.
    // Nothing on the DM's read-only sheet: confirming an answer would write.
    const id = computed(() => (this.store.readOnly() ? null : (this.character()?.id ?? null)));
    effect(() => {
      const characterId = id();
      untracked(() => {
        this.stopRequest?.();
        this.stopRequest = characterId
          ? this.backend.watchRequest(
              characterId,
              (request) => this.onRequest(request),
              () => this.request.set(null),
            )
          : null;
      });
    });
    // The campaign: watched while the character is in one.
    const campaignId = computed(() =>
      this.store.readOnly() ? null : (this.character()?.campaignId ?? null),
    );
    effect(() => {
      const current = campaignId();
      untracked(() => {
        this.stopCampaign?.();
        this.campaign.set(null);
        this.stopCampaign = current
          ? this.backend.watch(
              current,
              (c) => this.campaign.set(c),
              () => this.campaign.set(null),
            )
          : null;
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.stopRequest?.();
      this.stopCampaign?.();
    });
  }

  private onRequest(request: JoinRequest | null): void {
    this.request.set(request);
    const character = this.character();
    if (!request || isPending(request) || !character) return;
    const key = `${request.campaignId}:${request.status}:${request.updatedAt?.getTime() ?? 0}`;
    if (this.handled.has(key)) return;
    this.handled.add(key);
    const status = request.status as Exclude<JoinRequestStatus, 'pending'>;
    if (status === 'accepted') this.store.setCampaign(request.campaignId);
    else if (character.campaignId === request.campaignId) this.store.setCampaign(null);
    this.notice.set(answerText(status, character.name, request.campaignName));
    this.actions.confirmAnswer(this.activeCharacter()!, request).catch((error) => {
      // It stays and is confirmed on the next visit.
      this.handled.delete(key);
      reportWriteError('Confirming a campaign answer', error);
    });
  }

  private activeCharacter(): WithId<Character> | null {
    return this.character();
  }

  /** Why this character can't ask to join the campaign behind a code, or null. */
  async joinProblem(preview: JoinPreview): Promise<string | null> {
    const character = this.activeCharacter();
    const uid = this.auth.user()?.uid;
    if (!character || !uid) return null;
    return this.actions.problem(character, preview, this.request() ?? null, uid);
  }

  /** Sends a request with `code`; returns the problem, or null when it was sent. */
  async send(code: string): Promise<string | null> {
    const character = this.activeCharacter();
    const user = this.auth.user();
    if (!character || !user) return 'The sheet is still loading.';
    return this.run('Sending a join request', async () => {
      const result = await this.actions.send(character, code, user);
      return result.ok ? null : result.problem;
    });
  }

  async cancel(): Promise<string | null> {
    const character = this.activeCharacter();
    const state = this.state();
    const uid = this.auth.user()?.uid;
    if (!character || state.kind !== 'pending' || !uid) return null;
    return this.run('Cancelling a join request', async () => {
      await this.actions.cancel(character, state.request, uid);
      return null;
    });
  }

  async leave(): Promise<string | null> {
    const character = this.activeCharacter();
    const state = this.state();
    if (!character || state.kind !== 'member') return null;
    return this.run('Leaving a campaign', async () => {
      await this.actions.leave(character, state.campaign?.name ?? 'the campaign');
      this.store.setCampaign(null);
      return null;
    });
  }

  private async run(context: string, action: () => Promise<string | null>): Promise<string | null> {
    if (this.store.readOnly()) return READ_ONLY_PROBLEM;
    if (this.busy()) return null;
    this.busy.set(true);
    this.error.set(null);
    try {
      const problem = await action();
      this.error.set(problem);
      return problem;
    } catch (error) {
      const message = `${context} didn't work: ${reportWriteError(context, error)}`;
      this.error.set(message);
      return message;
    } finally {
      this.busy.set(false);
    }
  }
}
