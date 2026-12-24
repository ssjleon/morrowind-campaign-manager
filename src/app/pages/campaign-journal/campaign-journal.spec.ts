import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeCampaignBackend, FakeJournalBackend, testCampaign } from '../../campaigns/testing';
import { AuthService } from '../../core/auth.service';
import { JournalEntry, LogEntry, LogKind, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { JournalBackend } from '../../services/journal-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { PartyLog, PartyLogQuery } from '../../services/party-log';
import { CampaignJournalPage } from './campaign-journal';

const at = (day: number) => new Date(2026, 11, day, 20, 0);
const written = (id: string, more: object = {}) =>
  ({
    id,
    type: 'written',
    secret: false,
    authorId: 'bob',
    authorName: 'Vivec',
    characterId: 'char-bob',
    title: `Title ${id}`,
    text: `Text ${id}`,
    createdAt: at(1),
    updatedAt: at(1),
    ...more,
  }) as WithId<JournalEntry>;
const joined = {
  id: 'j',
  type: 'event',
  secret: false,
  event: 'joined',
  characterId: 'char-bob',
  characterName: 'Vivec',
  data: {},
  createdAt: at(1),
} as WithId<JournalEntry>;
const dmNote = (secret: boolean) =>
  written('dm', { authorId: 'dm', authorName: 'DM', characterId: null, secret });

/** Each character's own Journal, newest first; `fail` makes one unreadable. */
class FakePartyLog {
  logs: Record<string, WithId<LogEntry>[]> = {};
  fail = new Set<string>();
  queries: (PartyLogQuery & { id: string })[] = [];
  readonly open = new Map<object, () => void>();

  watch(
    id: string,
    q: PartyLogQuery,
    next: (entries: WithId<LogEntry>[]) => void,
    error: (error: unknown) => void,
  ) {
    this.queries.push({ id, ...q });
    const send = () =>
      this.fail.has(id)
        ? error(new Error('denied'))
        : next(
            (this.logs[id] ?? [])
              .filter((e) => !q.rollsOnly || e.kind === 'roll' || e.kind === 'initiative')
              .slice(0, q.max),
          );
    const key = {};
    this.open.set(key, send);
    send();
    return () => this.open.delete(key);
  }
  add(character: string, name: string, minute: number, text: string, kind: LogKind = 'roll') {
    const entry = {
      id: `${character}-${minute}`,
      characterId: character,
      characterName: name,
      authorId: 'x',
      kind,
      text,
      detail: `${text} in detail`,
      flag: null,
      createdAt: new Date(2026, 11, 1, 20, minute),
    } as WithId<LogEntry>;
    this.logs[character] = [entry, ...(this.logs[character] ?? [])];
    for (const send of [...this.open.values()]) send();
  }
}

describe('CampaignJournalPage', () => {
  let campaigns: FakeCampaignBackend;
  let journal: FakeJournalBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let partyLog: FakePartyLog;

  async function render(uid: string) {
    TestBed.configureTestingModule({
      imports: [CampaignJournalPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ uid }) } },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: CharacterBackend, useValue: { get: async () => ({ name: 'Vivec' }) } },
        { provide: JournalBackend, useValue: journal.asBackend() },
        { provide: PartyLog, useValue: partyLog },
        { provide: ConfirmService, useValue: confirm },
      ],
    });
    const fixture = TestBed.createComponent(CampaignJournalPage);
    fixture.componentRef.setInput('id', 'camp-1');
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const settle = () => fixture.whenStable();
    const button = (name: string, root: ParentNode = el) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(name));
    return {
      fixture,
      el,
      settle,
      button,
      items: () => [...el.querySelectorAll<HTMLElement>('ol > li')],
      click: async (name: string, root: ParentNode = el) => {
        button(name, root)!.click();
        await settle();
      },
      type: async (selector: string, value: string) => {
        const field = el.querySelector<HTMLInputElement>(selector)!;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        await settle();
      },
    };
  }

  beforeEach(() => {
    campaigns = new FakeCampaignBackend();
    campaigns.add(
      testCampaign({ members: { bob: { characterId: 'char-bob', playerName: 'Bob' } } }),
    );
    journal = new FakeJournalBackend();
    partyLog = new FakePartyLog();
    confirm = { ask: vi.fn(async () => true) };
  });

  it('a player sees entries and events, and changes only their own', async () => {
    journal.entries = [written('a'), dmNote(false), joined];
    const { el, items, button } = await render('bob');
    expect(journal.queries.at(-1)).toMatchObject({ isDm: false, filter: 'all' });
    const [mine, dms, event] = items();
    expect(mine.textContent).toContain('Vivec');
    expect(mine.textContent).toContain(
      new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(at(1)),
    );
    expect(button('Edit', mine)).toBeTruthy();
    expect(button('Delete', mine)).toBeTruthy();
    expect(dms.textContent).toContain('DM');
    expect(dms.querySelector('button')).toBeNull();
    expect(event.textContent).toContain('Vivec joined the campaign.');
    expect(event.querySelector('button')).toBeNull();
    // Back to the character; no DM links.
    expect(el.querySelector('a[href="/characters/char-bob"]')).toBeTruthy();
    expect(el.querySelector('a[href*="/run"]')).toBeNull();
  });

  it('a player writes as their character, without the "Only me" choice', async () => {
    const p = await render('bob');
    expect(p.el.textContent).toContain('Nothing here yet');
    await p.click('New entry');
    expect(p.el.querySelector('input[type="checkbox"]')).toBeNull();
    await p.click('Save');
    expect(p.el.textContent).toContain('Write something first');
    await p.type('textarea', '  We met in Balmora.  ');
    await p.click('Save');
    expect(journal.calls).toEqual(['create(Vivec, We met in Balmora.)']);
    expect(p.items()).toHaveLength(1);
    expect(p.el.querySelector('form')).toBeNull();
    expect(p.el.textContent).toContain('Entry added.');
  });

  it('the DM hides an entry, reveals it, and deletes anything but edits only their own', async () => {
    journal.entries = [written('a'), joined];
    const p = await render('dm');
    expect(journal.queries.at(-1)).toMatchObject({ isDm: true });
    await p.click('New entry');
    await p.type('textarea', 'He lies');
    p.el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await p.click('Save');
    expect(journal.calls).toEqual(['create(DM, He lies)']);
    let [mine, bobs, event] = p.items();
    expect(mine.textContent).toContain('Only me');
    expect(p.button('Edit', bobs)).toBeUndefined();
    expect(p.button('Delete', event)).toBeTruthy();
    await p.click('Show to the party', mine);
    [mine, bobs, event] = p.items();
    expect(mine.textContent).not.toContain('Only me');
    await p.click('Delete', bobs);
    await p.click('Delete', p.items()[1]);
    expect(journal.calls.slice(1)).toEqual(['reveal(entry-1)', 'remove(a)', 'remove(j)']);
    expect(confirm.ask).toHaveBeenCalledTimes(3);
  });

  it('edits in place; a live update never replaces what is typed', async () => {
    journal.entries = [written('a')];
    const p = await render('bob');
    await p.click('Edit');
    await p.type('textarea', 'Better words');
    journal.set([joined, written('a')]);
    await p.settle();
    expect(p.el.querySelector('textarea')!.value).toBe('Better words');
    journal.failNext = Object.assign(new Error('no'), { code: 'permission-denied' });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await p.click('Save');
    expect(p.el.querySelector('form [role="alert"]')!.textContent).toContain("Couldn't save it");
    expect(p.el.querySelector('textarea')!.value).toBe('Better words');
    spy.mockRestore();
    await p.click('Save');
    expect(p.items()[1].textContent).toContain('Better words');
  });

  it('asks before losing typed text', async () => {
    journal.entries = [written('a')];
    const p = await render('bob');
    expect(await p.fixture.componentInstance.canLeave()).toBe(true);
    await p.click('New entry');
    expect(document.activeElement).toBe(p.el.querySelector('form input'));
    await p.type('textarea', 'Unsaved');
    confirm.ask.mockResolvedValue(false);
    expect(await p.fixture.componentInstance.canLeave()).toBe(false);
    await p.click('Cancel');
    expect(p.el.querySelector('textarea')!.value).toBe('Unsaved');
    confirm.ask.mockResolvedValue(true);
    await p.click('Cancel');
    expect(p.el.querySelector('form')).toBeNull();
    expect(document.activeElement).toBe(p.button('New entry'));
  });

  it('filters, and loads older entries in pages', async () => {
    journal.entries = [joined, ...Array.from({ length: 45 }, (_, i) => written(`${i}`))];
    const p = await render('bob');
    expect(p.items()).toHaveLength(20);
    await p.click('Load older');
    expect(p.items()).toHaveLength(40);
    await p.click('Load older');
    expect(p.items()).toHaveLength(46);
    expect(p.button('Load older')).toBeUndefined();
    await p.click('Events');
    expect(p.items()).toHaveLength(1);
    expect(p.button('Events')!.getAttribute('aria-pressed')).toBe('true');
    await p.click('Written');
    // A new filter starts at the first page again.
    expect(p.items()).toHaveLength(20);
    expect(journal.queries.at(-1)).toEqual({ isDm: false, filter: 'written', max: 21 });
  });

  it('says so when the entries can not load, and tries again', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    journal.failWatch = Object.assign(new Error('index'), { code: 'failed-precondition' });
    const p = await render('bob');
    expect(p.el.querySelector('[role="alert"]')!.textContent).toContain("Couldn't load");
    journal.failWatch = null;
    journal.entries = [joined];
    await p.click('Try again');
    expect(p.items()).toHaveLength(1);
    spy.mockRestore();
  });

  describe('Player rolls (the DM)', () => {
    const party = () =>
      campaigns.add(
        testCampaign({
          members: {
            bob: { characterId: 'char-bob', playerName: 'Bob' },
            eve: { characterId: 'char-eve', playerName: 'Eve' },
          },
        }),
      );
    const texts = (p: Awaited<ReturnType<typeof render>>) =>
      [...p.el.querySelectorAll('app-player-rolls li .what')].map((x) => x.textContent!.trim());

    it('shows everyone together, live, newest first, with the names', async () => {
      party();
      partyLog.add('char-bob', 'Vivec', 1, 'Athletics check: 18');
      partyLog.add('char-eve', 'Almalexia', 2, 'Bought a sword', 'item');
      const p = await render('dm');
      expect(partyLog.queries).toEqual([]); // nothing is read until the tab is open
      await p.click('Player rolls');
      expect(p.button('Everything')!.getAttribute('aria-pressed')).toBe('true');
      expect(texts(p)).toEqual(['Bought a sword', 'Athletics check: 18']);
      expect(p.el.querySelector('app-player-rolls li')!.textContent).toContain('Almalexia');
      partyLog.add('char-bob', 'Vivec', 3, 'Longsword attack: 21');
      await p.settle();
      expect(texts(p)[0]).toBe('Longsword attack: 21');

      await p.click('Rolls only');
      expect(texts(p)).toEqual(['Longsword attack: 21', 'Athletics check: 18']);
      // Closing the tab stops the listeners.
      await p.click('Party Journal');
      expect(partyLog.open.size).toBe(0);
    });

    it('filters by character, also in a party of one', async () => {
      party();
      partyLog.add('char-bob', 'Vivec', 1, 'a');
      partyLog.add('char-eve', 'Almalexia', 2, 'b');
      const p = await render('dm');
      await p.click('Player rolls');
      const select = p.el.querySelector<HTMLSelectElement>('#rolls-character')!;
      const pick = async (id: string) => {
        select.value = id;
        select.dispatchEvent(new Event('change'));
        await p.settle();
      };
      await pick('char-bob');
      expect(texts(p)).toEqual(['a']);
      // Bob leaves: the whole party again.
      campaigns.add(
        testCampaign({ members: { eve: { characterId: 'char-eve', playerName: 'Eve' } } }),
      );
      await p.settle();
      expect(texts(p)).toEqual(['b']);
      await pick('char-eve');
      expect(texts(p)).toEqual(['b']);
    });

    it('loads older pages without skipping anyone', async () => {
      party();
      for (let i = 0; i < 30; i++) {
        partyLog.add(i % 3 ? 'char-bob' : 'char-eve', 'X', i, `r${i}`);
      }
      const p = await render('dm');
      await p.click('Player rolls');
      const newest = Array.from({ length: 30 }, (_, i) => `r${29 - i}`);
      expect(texts(p)).toEqual(newest.slice(0, 20));
      await p.click('Load older', p.el.querySelector('app-player-rolls')!);
      expect(texts(p)).toEqual(newest);
      expect(p.button('Load older', p.el.querySelector('app-player-rolls')!)).toBeUndefined();
    });

    it('names a character it can not read and still shows the others', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      party();
      partyLog.add('char-eve', 'Almalexia', 2, 'b');
      partyLog.fail.add('char-bob');
      const p = await render('dm');
      await p.click('Player rolls');
      const root = p.el.querySelector('app-player-rolls')!;
      expect(root.querySelector('[role="alert"]')!.textContent).toContain('Bob');
      expect(texts(p)).toEqual(['b']);
      partyLog.fail.clear();
      await p.click('Try again', root);
      expect(root.querySelector('[role="alert"]')).toBeNull();
      spy.mockRestore();
    });

    it('keeps an entry being written, and opens from ?view=rolls', async () => {
      const p = await render('dm');
      await p.click('New entry');
      await p.type('textarea', 'Half a sentence');
      p.fixture.componentRef.setInput('view', 'rolls');
      await p.settle();
      expect(p.el.querySelector<HTMLElement>('#journal-view-panel-journal')!.hidden).toBe(true);
      await p.click('Party Journal');
      expect(p.el.querySelector('textarea')!.value).toBe('Half a sentence');
    });

    it('does not exist for players, whatever the link says', async () => {
      const p = await render('bob');
      p.fixture.componentRef.setInput('view', 'rolls');
      await p.settle();
      expect(p.el.querySelector('[role="tab"], [role="tabpanel"], app-player-rolls')).toBeNull();
      expect(p.button('New entry')).toBeTruthy();
      expect(p.el.querySelector<HTMLElement>('#journal-view-panel-journal')!.hidden).toBe(false);
      expect(partyLog.queries).toEqual([]);
    });
  });

  it('is closed to everyone else, also once they are taken out', async () => {
    journal.entries = [joined];
    const p = await render('mallory');
    expect(p.el.textContent).toContain('Journal not found');
    expect(journal.queries).toEqual([]);

    TestBed.resetTestingModule();
    const bob = await render('bob');
    expect(bob.items()).toHaveLength(1);
    campaigns.add(testCampaign());
    await bob.settle();
    expect(bob.el.textContent).toContain('Journal not found');
    expect(bob.items()).toHaveLength(0);
  });
});
