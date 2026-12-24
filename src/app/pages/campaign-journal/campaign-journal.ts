import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { eventText, isEdited } from '../../campaigns/journal';
import { AuthService } from '../../core/auth.service';
import { reportWriteError, withTimeout } from '../../core/firestore-errors';
import type { CanLeave } from '../../core/unsaved-changes.guard';
import {
  Campaign,
  DM_AUTHOR,
  JOURNAL_PAGE,
  JournalEntry,
  JournalFilter,
  JournalText,
  WithId,
  WrittenEntry,
} from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { JournalBackend } from '../../services/journal-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { TabList } from '../character-sheet/parts/tab-list';
import { JournalForm } from './journal-form';
import { PlayerRolls } from './player-rolls';

type Written = WithId<WrittenEntry>;

/**
 * The campaign's shared Journal (/campaigns/:id/journal), for the DM and every party member:
 * what they write, and the events the app posts. Live, newest first, JOURNAL_PAGE at a time.
 * Only this page reads it, so a Journal that can't load never affects the sheet or the DM
 * screen. Who may read and write what is enforced by firestore.rules; players' queries leave
 * out hidden entries (JournalBackend.watch). The DM also has the "Player rolls" tab (PlayerRolls).
 */
@Component({
  selector: 'app-campaign-journal',
  imports: [JournalForm, Panel, PlayerRolls, RouterLink, TabList],
  templateUrl: './campaign-journal.html',
  styleUrl: './campaign-journal.scss',
})
export class CampaignJournalPage implements CanLeave {
  /** The route's :id. */
  readonly id = input.required<string>();
  /** ?view=rolls opens the DM's Player rolls (the DM screen links there). */
  readonly view = input<string>();

  private readonly campaigns = inject(CampaignBackend);
  private readonly characters = inject(CharacterBackend);
  private readonly journal = inject(JournalBackend);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly injector = inject(Injector);

  /** undefined while loading, null when it is gone or the user isn't in it. */
  protected readonly campaign = signal<WithId<Campaign> | null | undefined>(undefined);
  protected readonly loadError = signal(false);
  protected readonly entries = signal<WithId<JournalEntry>[] | undefined>(undefined);
  protected readonly hasMore = signal(false);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  protected readonly filter = signal<JournalFilter>('all');
  private readonly max = signal(JOURNAL_PAGE);
  /** Raised by Try again. */
  private readonly attempt = signal(0);

  private readonly uid = computed(() => this.auth.user()?.uid ?? null);
  protected readonly isDm = computed(() => this.campaign()?.dmId === this.uid());
  protected readonly characterId = computed(
    () => this.campaign()?.members[this.uid() ?? '']?.characterId ?? null,
  );
  /** The DM's tabs; players have only the Journal, and nothing of the other tab is ever read. */
  protected readonly tabs = [
    { id: 'journal', label: 'Party Journal' },
    { id: 'rolls', label: 'Player rolls' },
  ];
  protected readonly tab = linkedSignal<string>(() =>
    this.view() === 'rolls' ? 'rolls' : 'journal',
  );
  protected readonly showRolls = computed(() => this.isDm() && this.tab() === 'rolls');
  protected readonly members = computed(() => Object.values(this.campaign()?.members ?? {}));
  /** Whose view to load; null until the user is known to be in the campaign. */
  private readonly role = computed(() => {
    if (!this.campaign() || this.loadError()) return null;
    return this.isDm() ? 'dm' : this.characterId() && 'player';
  });

  /** The form that is open: 'new', an entry's id, or none. */
  protected readonly editing = signal<string | null>(null);
  private readonly forms = viewChildren(JournalForm);
  /** What is being saved: 'new' or an entry's id. */
  protected readonly busy = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly status = signal('');

  protected readonly filters: { id: JournalFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'written', label: 'Written' },
    { id: 'event', label: 'Events' },
  ];
  protected readonly emptyText: Record<JournalFilter, string> = {
    all: 'Nothing here yet. Write the first entry.',
    written: 'Nobody has written anything yet.',
    event: 'No events yet. Joining, levels, items, encounters and defeated enemies appear here.',
  };
  protected readonly eventText = eventText;
  protected readonly isEdited = isEdited;
  private readonly format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  constructor() {
    const stops: { campaign?: () => void; entries?: () => void } = {};
    effect(() => {
      const [id, uid] = [this.id(), this.uid()];
      this.attempt();
      untracked(() => {
        stops.campaign?.();
        this.campaign.set(undefined);
        this.loadError.set(false);
        if (!uid) return;
        stops.campaign = this.campaigns.watch(
          id,
          (c) => this.campaign.set(c && (c.dmId === uid || uid in c.members) ? c : null),
          (error) => {
            // Not in the campaign, or not any more.
            if ((error as { code?: string }).code === 'permission-denied') this.campaign.set(null);
            else this.loadError.set(true);
          },
        );
      });
    });
    effect(() => {
      const [id, role, filter, max] = [this.id(), this.role(), this.filter(), this.max()];
      this.attempt();
      untracked(() => {
        stops.entries?.();
        this.failed.set(false);
        this.loading.set(true);
        if (!role) return this.entries.set(undefined);
        // One more than is shown tells whether there are older ones.
        stops.entries = this.journal.watch(
          id,
          { isDm: role === 'dm', filter, max: max + 1 },
          (list) => {
            this.entries.set(list.slice(0, max));
            this.hasMore.set(list.length > max);
            this.loading.set(false);
          },
          (error) => {
            console.error('Loading the party Journal failed', error);
            this.failed.set(true);
          },
        );
      });
    });
    inject(DestroyRef).onDestroy(() => {
      stops.campaign?.();
      stops.entries?.();
    });
  }

  protected date(date: Date | null): string {
    return date ? this.format.format(date) : '';
  }

  protected iso(date: Date | null): string | null {
    return date?.toISOString() ?? null;
  }

  protected canEdit(e: Written): boolean {
    return e.authorId === this.uid() && this.campaign()?.status === 'active';
  }

  /** For buttons' screen-reader text. */
  protected nameOf(e: Written): string {
    return e.title || `${e.authorName}, ${this.date(e.createdAt)}`;
  }

  protected retry(): void {
    this.attempt.update((n) => n + 1);
  }

  protected async show(filter: JournalFilter): Promise<void> {
    if (filter === this.filter()) return;
    // An entry being edited may not be in the new list.
    if (this.editing() !== 'new') {
      if (!(await this.canLeave())) return;
      this.editing.set(null);
    }
    this.entries.set(undefined);
    this.max.set(JOURNAL_PAGE);
    this.filter.set(filter);
  }

  protected older(): void {
    this.max.update((n) => n + JOURNAL_PAGE);
  }

  /** Opens a form, one at a time. */
  protected async open(what: string): Promise<void> {
    if (!(await this.canLeave())) return;
    this.formError.set(null);
    this.editing.set(what);
  }

  protected async cancel(): Promise<void> {
    if (await this.canLeave()) this.close();
  }

  /** Closes the form and puts focus back on the button that opened it. */
  private close(): void {
    const id = `journal-${this.editing()}`;
    this.editing.set(null);
    afterNextRender(() => document.getElementById(id)?.focus(), { injector: this.injector });
  }

  /** Asks before losing typed text. */
  async canLeave(): Promise<boolean> {
    if (!this.forms().some((f) => f.dirty())) return true;
    return this.confirm.ask({
      title: 'Discard what you wrote?',
      message: "It isn't saved in the Journal yet.",
      confirmLabel: 'Discard',
      cancelLabel: 'Keep writing',
    });
  }

  protected async create(text: JournalText): Promise<void> {
    await this.write('new', 'Entry added.', async (campaignId) => {
      const characterId = this.isDm() ? null : this.characterId();
      const name = characterId ? (await this.characters.get(characterId))?.name : DM_AUTHOR;
      await this.journal.create(
        campaignId,
        { authorId: this.uid()!, authorName: name ?? '', characterId },
        text,
      );
    });
  }

  protected async save(e: Written, text: JournalText): Promise<void> {
    await this.write(e.id, 'Entry saved.', (id) => this.journal.edit(id, e.id, text));
  }

  /** Saves the open form; on failure it stays open with the text and the reason. */
  private async write(
    what: string,
    done: string,
    send: (campaignId: string) => Promise<void>,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(what);
    this.formError.set(null);
    this.status.set('');
    try {
      await withTimeout(send(this.id()));
      this.busy.set(null);
      this.close();
      this.status.set(done);
    } catch (error) {
      this.formError.set(`Couldn't save it: ${reportWriteError('Saving a Journal entry', error)}`);
    } finally {
      this.busy.set(null);
    }
  }

  protected async reveal(e: Written): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Show this entry to the party?',
      message: 'Every player in the campaign can read it from now on, with its original date.',
      confirmLabel: 'Show it',
    });
    if (ok)
      await this.act(e.id, 'The party can read it now.', (id) => this.journal.reveal(id, e.id));
  }

  protected async remove(e: WithId<JournalEntry>): Promise<void> {
    const ok = await this.confirm.ask({
      title: e.type === 'event' ? 'Delete this event?' : 'Delete this entry?',
      message: e.type === 'event' ? eventText(e) : `${this.nameOf(e)}. This can't be undone.`,
      confirmLabel: 'Delete',
    });
    if (ok) await this.act(e.id, 'Deleted.', (id) => this.journal.remove(id, e.id));
  }

  private async act(
    what: string,
    done: string,
    send: (campaignId: string) => Promise<void>,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(what);
    this.actionError.set(null);
    this.status.set('');
    try {
      await withTimeout(send(this.id()));
      this.status.set(done);
    } catch (error) {
      this.actionError.set(
        `That didn't work: ${reportWriteError('Changing the party Journal', error)}`,
      );
    } finally {
      this.busy.set(null);
    }
  }
}
