import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  OnInit,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { inviteLink, freeJoinCode, spacedJoinCode } from '../../campaigns/join-code';
import { levelNote, playerCountText } from '../../campaigns/join';
import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import { NoticeService } from '../../core/notice.service';
import {
  Campaign,
  CampaignSettings,
  CharacterDoc,
  CharacterSummary,
  JoinRequest,
  WithId,
} from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { CampaignForm } from '../../shared/campaign-form/campaign-form';
import { CampaignPreview } from '../../shared/campaign-preview/campaign-preview';
import { CharacterSummaryView } from '../../shared/character-summary/character-summary';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../shared/dice-random';
import { Panel } from '../../shared/panel/panel';
import { raceClassNames } from '../../shared/race-class-names';

/** A party member's character as the page shows it (summary null: loading or unreadable). */
interface PartyRow {
  playerId: string;
  playerName: string;
  characterId: string;
  summary: CharacterSummary | null;
  loading: boolean;
}

/** What comes in later parts, shown as text (no dead buttons). */
export const COMING_NEXT = [
  { name: 'Initiative', text: 'The turn order for encounters, with your creatures.' },
  { name: 'Bestiary', text: 'Creatures and NPCs from the Bestiary to add to encounters.' },
  { name: 'Items', text: "Adding and removing items in your players' inventories." },
  { name: 'Journal', text: "The campaign's shared journal of rolls and events." },
];

/**
 * The DM's page of one campaign (dmGuard lets only the DM in): the header, the invite (code,
 * link, new code), pending requests, the party, the settings with Delete campaign, and what
 * comes next. The campaign and the requests are live (onSnapshot), so a player leaving or a
 * new request shows at once.
 */
@Component({
  selector: 'app-campaign',
  imports: [CampaignForm, CampaignPreview, CharacterSummaryView, Panel, RouterLink],
  templateUrl: './campaign.html',
  styleUrl: './campaign.scss',
})
export class CampaignPage implements OnInit {
  /** The route's :id. */
  readonly id = input.required<string>();

  private readonly backend = inject(CampaignBackend);
  private readonly characters = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);
  private readonly confirm = inject(ConfirmService);
  private readonly notice = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly random = inject(DICE_RANDOM);
  private readonly destroyRef = inject(DestroyRef);

  /** undefined while loading, null when it doesn't exist (any more). */
  protected readonly campaign = signal<WithId<Campaign> | null | undefined>(undefined);
  protected readonly loadError = signal(false);
  protected readonly requests = signal<JoinRequest[]>([]);
  protected readonly requestsError = signal(false);
  /** Party characters by id: the document, 'loading', or null when it couldn't be read. */
  private readonly partyDocs = signal<Map<string, WithId<CharacterDoc> | null | 'loading'>>(
    new Map(),
  );
  private readonly stops: (() => void)[] = [];

  protected readonly names = resource({ loader: () => raceClassNames(this.rulesData) });

  /** The action running, e.g. 'accept:<characterId>', 'code', 'settings', 'delete'. */
  protected readonly busy = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  /** Short confirmations for screen readers and sighted users ("Copied"). */
  protected readonly status = signal<string | null>(null);

  protected readonly spaced = computed(() => {
    const c = this.campaign();
    return c ? spacedJoinCode(c.joinCode) : '';
  });
  protected readonly link = computed(() => {
    const c = this.campaign();
    return c ? inviteLink(location.origin, c.joinCode) : '';
  });
  protected readonly memberCount = computed(
    () => Object.keys(this.campaign()?.members ?? {}).length,
  );
  protected readonly players = computed(() => {
    const c = this.campaign();
    return c ? playerCountText(this.memberCount(), c.maxPlayers) : '';
  });
  protected readonly info = computed(() => {
    const c = this.campaign();
    return c ? { ...c, playerCount: this.memberCount() } : null;
  });
  protected readonly settings = computed<CampaignSettings | null>(() => {
    const c = this.campaign();
    return c
      ? {
          name: c.name,
          description: c.description,
          startingLevel: c.startingLevel,
          maxPlayers: c.maxPlayers,
          tableRules: c.tableRules,
        }
      : null;
  });

  protected readonly party = computed<PartyRow[]>(() => {
    const docs = this.partyDocs();
    return Object.entries(this.campaign()?.members ?? {})
      .map(([playerId, m]) => {
        const doc = docs.get(m.characterId);
        const loading = doc === undefined || doc === 'loading';
        const summary: CharacterSummary | null =
          doc && doc !== 'loading' && doc.status === 'active'
            ? {
                name: doc.name,
                raceId: doc.raceId,
                sex: doc.sex,
                classId: doc.classId,
                level: doc.level,
              }
            : null;
        return {
          playerId,
          playerName: m.playerName,
          characterId: m.characterId,
          summary,
          loading,
        };
      })
      .sort((a, b) => (a.summary?.name ?? '').localeCompare(b.summary?.name ?? ''));
  });

  protected readonly comingNext = COMING_NEXT;
  protected readonly levelNote = levelNote;

  constructor() {
    // Loads the party's characters as members come and go (each once).
    effect(() => {
      const members = Object.values(this.campaign()?.members ?? {});
      const missing = members.filter((m) => !untracked(this.partyDocs).has(m.characterId));
      if (!missing.length) return;
      untracked(() =>
        this.partyDocs.update((map) => {
          const next = new Map(map);
          for (const m of missing) next.set(m.characterId, 'loading');
          return next;
        }),
      );
      for (const m of missing) {
        const done = (doc: WithId<CharacterDoc> | null) =>
          this.partyDocs.update((map) => new Map(map).set(m.characterId, doc));
        this.characters.get(m.characterId).then(done, () => done(null));
      }
    });

    // The requests need the DM's uid (the query is "where dmId == uid"): start once loaded.
    let requestsStarted = false;
    effect(() => {
      const c = this.campaign();
      if (!c || requestsStarted) return;
      requestsStarted = true;
      untracked(() =>
        this.stops.push(
          this.backend.watchRequests(
            c.id,
            c.dmId,
            (list) => {
              this.requests.set(list);
              this.requestsError.set(false);
            },
            () => this.requestsError.set(true),
          ),
        ),
      );
    });
    this.destroyRef.onDestroy(() => this.stops.forEach((stop) => stop()));
  }

  ngOnInit(): void {
    this.stops.push(
      this.backend.watch(
        this.id(),
        (c) => {
          this.campaign.set(c);
          this.loadError.set(false);
        },
        () => this.loadError.set(true),
      ),
    );
  }

  /** Why Accept is unavailable for this request, or null. */
  protected acceptProblem(request: JoinRequest): string | null {
    const c = this.campaign();
    if (!c) return null;
    if (c.members[request.ownerId]) {
      return 'This player already has a character in the campaign.';
    }
    if (this.memberCount() >= c.maxPlayers) {
      return `The campaign is full (${this.players()}). Raise Max players in the settings, or remove a character.`;
    }
    return null;
  }

  protected async copy(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.status.set(`${what} copied.`);
    } catch {
      this.status.set(`Couldn't copy the ${what.toLowerCase()}: select it and copy it by hand.`);
    }
  }

  protected async newCode(): Promise<void> {
    const c = this.campaign();
    if (!c) return;
    const ok = await this.confirm.ask({
      title: 'Make a new join code?',
      message: `The code ${spacedJoinCode(c.joinCode)} and its invite link stop working. Requests already sent stay.`,
      confirmLabel: 'New code',
    });
    if (!ok) return;
    await this.run('code', 'Making a new join code', async () => {
      const code = await freeJoinCode((x) => this.backend.codeTaken(x), this.random);
      await this.backend.newCode(c, code);
      this.status.set(`New join code: ${spacedJoinCode(code)}.`);
    });
  }

  protected async accept(request: JoinRequest): Promise<void> {
    const c = this.campaign();
    if (!c || this.acceptProblem(request)) return;
    await this.run(`accept:${request.characterId}`, 'Accepting a request', async () => {
      await this.backend.accept(c, request);
      this.status.set(`${request.character.name} joined the campaign.`);
    });
  }

  protected async decline(request: JoinRequest): Promise<void> {
    await this.run(`decline:${request.characterId}`, 'Declining a request', async () => {
      await this.backend.answer(request.characterId, 'declined');
      this.status.set(`Declined ${request.character.name}'s request.`);
    });
  }

  protected async remove(row: PartyRow): Promise<void> {
    const c = this.campaign();
    if (!c) return;
    const name = row.summary?.name ?? 'this character';
    const ok = await this.confirm.ask({
      title: `Remove ${name}?`,
      message: `${name} leaves ${c.name}. ${row.playerName} sees it on the character's sheet. Nothing about the character is deleted.`,
      confirmLabel: 'Remove',
      cancelLabel: 'Keep them',
    });
    if (!ok) return;
    await this.run(`remove:${row.playerId}`, 'Removing a character', async () => {
      await this.backend.removeMember(c, row.playerId, 'removed');
      this.status.set(`${name} was removed from the campaign.`);
    });
  }

  protected async saveSettings(settings: CampaignSettings): Promise<void> {
    const c = this.campaign();
    if (!c) return;
    await this.run('settings', 'Saving campaign settings', async () => {
      await this.backend.saveSettings(c, settings);
      this.status.set('Settings saved.');
    });
  }

  protected async deleteCampaign(): Promise<void> {
    const c = this.campaign();
    if (!c) return;
    const ok =
      c.status === 'deleting' ||
      (await this.confirm.ask({
        title: `Delete ${c.name}?`,
        message:
          'The campaign, its join code and its requests are deleted for good. Every character in it is released (players are told); nothing about the characters is deleted.',
        confirmLabel: 'Delete campaign',
        cancelLabel: 'Keep it',
        requireText: { label: `Type "${c.name}" to confirm`, value: c.name },
      }));
    if (!ok) return;
    const done = await this.run('delete', 'Deleting a campaign', () =>
      this.backend.deleteCampaign(c.id),
    );
    if (done) {
      this.notice.show(`${c.name} was deleted.`);
      await this.router.navigate(['/dashboard']);
    }
  }

  /** Runs one action at a time; a failure shows its reason. Returns whether it worked. */
  private async run(key: string, context: string, action: () => Promise<void>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(key);
    this.actionError.set(null);
    this.status.set(null);
    try {
      await withTimeout(action());
      return true;
    } catch (error) {
      this.actionError.set(`${context} didn't work: ${reportWriteError(context, error)}`);
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}
