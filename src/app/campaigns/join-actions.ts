/**
 * The player's side of joining, shared by the join page, the sheet's campaign dialog and
 * character creation: sending a request (after checking every refusal), cancelling it,
 * confirming the DM's answer and leaving. Each writes its journal line in the same batch.
 *
 * Uses CampaignBackend (Firestore), so only lazy pages may inject it.
 */
import { inject, Injectable } from '@angular/core';
import { withTimeout } from '../core/firestore-errors';
import {
  AppUser,
  Character,
  JoinPreview,
  JoinRequest,
  JoinRequestStatus,
  journalWrite,
  WithId,
} from '../models';
import { CampaignBackend } from '../services/campaign-backend';
import { CharacterBackend } from '../services/character-backend';
import {
  answerText,
  campaignLine,
  isPending,
  joinProblem,
  leftText,
  newJoinRequest,
  requestCancelledText,
  requestSentText,
  shownName,
  UNKNOWN_CODE,
} from './join';
import { joinCodeProblem, normalizeJoinCode } from './join-code';

export type SendResult = { ok: true; preview: JoinPreview } | { ok: false; problem: string };

@Injectable({ providedIn: 'root' })
export class JoinActions {
  private readonly backend = inject(CampaignBackend);
  private readonly characters = inject(CharacterBackend);

  /** The campaign behind a code, or why there is none. */
  async lookUp(
    text: string,
  ): Promise<{ code: string; preview: JoinPreview | null; problem: string | null }> {
    const code = normalizeJoinCode(text);
    const problem = joinCodeProblem(code);
    if (problem) return { code, preview: null, problem };
    const preview = await this.backend.preview(code);
    return { code, preview, problem: preview ? null : UNKNOWN_CODE };
  }

  /** Why this character can't ask to join, or null: every refusal the app can know. */
  async problem(
    character: WithId<Character>,
    preview: JoinPreview | null,
    request: JoinRequest | null,
    uid: string,
  ): Promise<string | null> {
    // Unreadable: the rules still refuse a second character.
    const mine = await this.characters.listMine(uid).catch(() => []);
    return joinProblem({ preview, character, uid, request, mine });
  }

  /**
   * Sends the character's request with `code`, checked again just before (the campaign may
   * have filled up). A DM's answer still waiting on the character is confirmed first.
   */
  async send(character: WithId<Character>, code: string, user: AppUser): Promise<SendResult> {
    const [preview, request] = await Promise.all([
      this.backend.preview(code),
      this.backend.getRequest(character.id),
    ]);
    const problem = await this.problem(character, preview, request, user.uid);
    if (problem || !preview) return { ok: false, problem: problem ?? UNKNOWN_CODE };
    if (request && !isPending(request)) await this.confirmAnswer(character, request);
    await withTimeout(
      this.backend.sendRequest(
        newJoinRequest(character, preview, code, shownName(user.displayName, 'A player')),
        journalWrite(
          character,
          campaignLine(requestSentText(character.name, preview.name)),
          user.uid,
        ),
      ),
    );
    return { ok: true, preview };
  }

  async cancel(character: WithId<Character>, request: JoinRequest, uid: string): Promise<void> {
    await withTimeout(
      this.backend.closeRequest(
        character.id,
        journalWrite(
          character,
          campaignLine(requestCancelledText(character.name, request.campaignName)),
          uid,
        ),
      ),
    );
  }

  /** The DM's answer (accepted, declined, removed, closed) goes to the journal and is deleted. */
  async confirmAnswer(character: WithId<Character>, request: JoinRequest): Promise<void> {
    if (isPending(request)) return;
    await withTimeout(
      this.backend.closeRequest(
        character.id,
        journalWrite(
          character,
          campaignLine(
            answerText(
              request.status as Exclude<JoinRequestStatus, 'pending'>,
              character.name,
              request.campaignName,
            ),
          ),
          character.ownerId,
        ),
      ),
    );
  }

  async leave(character: WithId<Character>, campaignName: string): Promise<void> {
    await withTimeout(
      this.backend.leave(
        character,
        journalWrite(
          character,
          campaignLine(leftText(character.name, campaignName)),
          character.ownerId,
        ),
      ),
    );
  }
}
