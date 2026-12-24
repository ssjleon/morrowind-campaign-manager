import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { JoinActions } from '../../campaigns/join-actions';
import { ALREADY_PLAYING, joinProblem } from '../../campaigns/join';
import { spacedJoinCode } from '../../campaigns/join-code';
import { AuthService } from '../../core/auth.service';
import { reportWriteError } from '../../core/firestore-errors';
import { Character, CharacterDoc, JoinPreview, JoinRequest, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { CampaignPreview } from '../../shared/campaign-preview/campaign-preview';
import { CharacterSummaryView } from '../../shared/character-summary/character-summary';
import { Panel } from '../../shared/panel/panel';
import { raceClassNames } from '../../shared/race-class-names';

/** One of the player's characters, and why it can't ask to join (null: it can). */
interface Choice {
  character: WithId<CharacterDoc>;
  problem: string | null;
}

/**
 * Joining a campaign with a code (/join) or an invite link (/join/<code>): the campaign's
 * preview, then which of the player's characters asks to join, or a new character (the
 * request is sent when it is finished). authGuard and verifiedGuard bring signed-out users
 * back here after signing in.
 */
@Component({
  selector: 'app-join',
  imports: [CampaignPreview, CharacterSummaryView, Panel, RouterLink],
  templateUrl: './join.html',
  styleUrl: './join.scss',
})
export class JoinPage {
  /** The invite link's code (route :code), if any. */
  readonly code = input<string>();

  private readonly auth = inject(AuthService);
  private readonly actions = inject(JoinActions);
  private readonly campaigns = inject(CampaignBackend);
  private readonly characters = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);

  protected readonly typed = signal('');
  protected readonly looking = signal(false);
  protected readonly lookup = signal<{ code: string; preview: JoinPreview } | null>(null);
  protected readonly codeProblem = signal<string | null>(null);
  protected readonly selected = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected readonly sendError = signal<string | null>(null);
  protected readonly sent = signal<{ id: string; name: string; campaign: string } | null>(null);

  protected readonly names = resource({ loader: () => raceClassNames(this.rulesData) });

  /** The player's characters with their join request (pending or an answer), if any. */
  protected readonly mine = resource({
    params: () => {
      const user = this.auth.user();
      return user ? { uid: user.uid } : undefined;
    },
    loader: async ({ params }) => {
      const list = await this.characters.listMine(params.uid);
      return Promise.all(
        list
          .filter((c) => c.status !== 'deleting')
          .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0))
          .map(async (character) => ({
            character,
            request:
              character.status === 'active'
                ? await this.campaigns.getRequest(character.id).catch(() => null)
                : null,
          })),
      );
    },
  });

  protected readonly isDm = computed(() => this.lookup()?.preview.dmId === this.auth.user()?.uid);

  protected readonly choices = computed<Choice[]>(() => {
    const found = this.lookup();
    const uid = this.auth.user()?.uid;
    if (!found || !uid) return [];
    const mine = (this.mine.value() ?? []).map((m) => m.character);
    return (this.mine.value() ?? []).map(({ character, request }) => ({
      character,
      problem: joinProblem({ preview: found.preview, character, uid, request, mine }),
    }));
  });

  protected readonly canPick = computed(() => this.choices().some((c) => !c.problem));
  /** One character per player per campaign: a new one would be refused too. */
  protected readonly alreadyPlaying = computed(() =>
    (this.mine.value() ?? []).some(
      (m) => m.character.campaignId === this.lookup()?.preview.campaignId,
    ),
  );
  protected readonly alreadyPlayingText = ALREADY_PLAYING;
  protected readonly spaced = spacedJoinCode;

  constructor() {
    // An invite link looks its code up straight away.
    effect(() => {
      const code = this.code();
      if (code) {
        this.typed.set(code);
        void this.look();
      }
    });
  }

  protected async look(): Promise<void> {
    this.looking.set(true);
    this.codeProblem.set(null);
    this.lookup.set(null);
    this.selected.set(null);
    this.sent.set(null);
    this.sendError.set(null);
    try {
      const { code, preview, problem } = await this.actions.lookUp(this.typed());
      if (preview) this.lookup.set({ code, preview });
      this.codeProblem.set(problem);
    } catch (error) {
      this.codeProblem.set(
        `Couldn't look the code up: ${reportWriteError('Looking up a join code', error)}`,
      );
    } finally {
      this.looking.set(false);
    }
  }

  protected summary(c: WithId<CharacterDoc>) {
    return c.status === 'active' && c.raceId && c.classId && c.sex
      ? { name: c.name, raceId: c.raceId, classId: c.classId, sex: c.sex, level: c.level }
      : null;
  }

  protected async send(): Promise<void> {
    const found = this.lookup();
    const user = this.auth.user();
    const choice = this.choices().find((c) => c.character.id === this.selected());
    if (!found || !user || this.sending()) return;
    if (!choice || choice.problem) {
      this.sendError.set(choice?.problem ?? 'Pick the character who asks to join.');
      return;
    }
    const character = choice.character as WithId<Character>;
    this.sending.set(true);
    this.sendError.set(null);
    try {
      const result = await this.actions.send(character, found.code, user);
      if (result.ok) {
        this.sent.set({ id: character.id, name: character.name, campaign: result.preview.name });
        this.mine.reload();
      } else {
        this.sendError.set(result.problem);
      }
    } catch (error) {
      this.sendError.set(
        `Couldn't send the request: ${reportWriteError('Sending a join request', error)}`,
      );
    } finally {
      this.sending.set(false);
    }
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
