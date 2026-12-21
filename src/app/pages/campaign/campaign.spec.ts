import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FakeCampaignBackend, testCampaign, testRequest } from '../../campaigns/testing';
import { NoticeService } from '../../core/notice.service';
import { GiveDialogService } from '../../items/give-dialog';
import { CampaignBackend } from '../../services/campaign-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { item, testCharacter } from '../character-sheet/logic/testing';
import { FakeSheetBackend, sheetProviders } from '../character-sheet/sheet-testing';
import { CampaignPage } from './campaign';

describe('CampaignPage', () => {
  let campaigns: FakeCampaignBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let characters: FakeSheetBackend;
  const bobsCharacter = () => ({
    ...testCharacter({ name: 'Vivec' }, { ownerId: 'bob', campaignId: 'camp-1' }),
    id: 'char-bob',
  });

  beforeEach(() => {
    campaigns = new FakeCampaignBackend();
    confirm = { ask: vi.fn(async () => true) };
    const fakes = sheetProviders();
    characters = fakes.backend;
    characters.docs.set('char-bob', bobsCharacter());
    TestBed.configureTestingModule({
      imports: [CampaignPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: ConfirmService, useValue: confirm },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(CampaignPage);
    fixture.componentRef.setInput('id', 'camp-1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(text),
    )!;

  it('shows the header, the code and the empty lists', async () => {
    campaigns.add(testCampaign());
    const { el } = await render();
    expect(el.querySelector('h1')?.textContent).toContain('The Red Year');
    expect(el.textContent).toContain('Starting level 1');
    expect(el.textContent).toContain('0 / 4 players');
    expect(el.querySelector('.code')?.textContent).toContain('ABC 234');
    expect(el.textContent).toContain('/join/ABC234');
    expect(el.textContent).toContain('No requests waiting.');
    expect(el.textContent).toContain('No characters yet.');
    // What comes next is text, not buttons.
    expect(el.querySelector('.coming')?.textContent).toContain('Journal');
    expect(button(el, 'Journal')).toBeUndefined();
    expect(el.querySelector('.coming')?.textContent).not.toContain('Items');
    // Initiative is here now: the DM screen.
    expect(el.querySelector('.coming')?.textContent).not.toContain('Initiative');
    const run = el.querySelector<HTMLAnchorElement>('a.run');
    expect(run?.textContent).toContain('Run session');
    expect(run?.getAttribute('href')).toMatch(/\/campaigns\/[^/]+\/run$/);
  });

  it('says when the campaign does not exist', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Campaign not found');
  });

  it('accepts a request: the character joins the party', async () => {
    campaigns.add(testCampaign());
    campaigns.setRequest(
      testRequest({ characterId: 'char-bob', ownerId: 'bob', playerName: 'Bob' }),
    );
    const { fixture, el } = await render();
    expect(el.textContent).toContain('Player: Bob');
    button(el, 'Accept').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaigns.calls).toContain('accept(char-bob)');
    expect(el.textContent).toContain('No requests waiting.');
    expect(el.textContent).toContain('1 / 4 players');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.party')?.textContent).toContain('Vivec');
  });

  it("notes a request's level and refuses Accept when full", async () => {
    campaigns.add(
      testCampaign({
        maxPlayers: 1,
        members: { carol: { characterId: 'c', playerName: 'Carol' } },
      }),
    );
    const base = testRequest();
    campaigns.setRequest({ ...base, character: { ...base.character, level: 5 } });
    const { fixture, el } = await render();
    expect(el.textContent).toContain('Level 5: the campaign starts at level 1.');
    const accept = button(el, 'Accept');
    expect(accept.getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('.problem')?.textContent).toContain('full');
    accept.click();
    await fixture.whenStable();
    expect(campaigns.calls).not.toContain('accept(char-1)');
  });

  it('declines a request', async () => {
    campaigns.add(testCampaign());
    campaigns.setRequest(testRequest());
    const { fixture, el } = await render();
    button(el, 'Decline').click();
    await fixture.whenStable();
    expect(campaigns.calls).toContain('answer(char-1, declined)');
  });

  it('removes a party member after asking', async () => {
    campaigns.add(
      testCampaign({ members: { bob: { characterId: 'char-bob', playerName: 'Bob' } } }),
    );
    const { fixture, el } = await render();
    button(el, 'Remove').click();
    await fixture.whenStable();
    expect(confirm.ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove Vivec?' }));
    expect(campaigns.calls).toContain('removeMember(bob)');
  });

  describe('the party cards', () => {
    const withBob = () =>
      testCampaign({ members: { bob: { characterId: 'char-bob', playerName: 'Bob' } } });
    const card = (el: HTMLElement) => el.querySelector<HTMLElement>('app-party-card')!;
    const meter = (el: HTMLElement, i: number) =>
      card(el).querySelectorAll('[role="meter"]')[i].getAttribute('aria-valuenow');

    it('shows who they are, their resources, AC and passives, and links to the sheet', async () => {
      characters.items = [{ ...item('iron-dagger', { equipped: true }), id: 'i1' }];
      campaigns.add(withBob());
      const { el } = await render();
      const text = card(el).textContent!.replace(/\s+/g, ' ');
      expect(text).toContain('Vivec');
      expect(text).toContain('Level 1 High Elf');
      expect(card(el).querySelector('.class-mage')?.textContent).toContain('Mage');
      expect(text).toContain('Played by Bob');
      expect(card(el).querySelector('img')!.getAttribute('src')).toBe(
        '/images/races/High_Elf_male.svg',
      );
      expect(card(el).querySelectorAll('app-resource-bar')).toHaveLength(3);
      expect(meter(el, 0)).toBe('9');
      expect(text).toMatch(/AC\s*\d+/);
      expect(text).toContain('Passive Perception');
      expect(card(el).querySelector('a')!.getAttribute('href')).toBe(
        '/campaigns/camp-1/party/char-bob',
      );
      // Remove stays outside the card's link.
      expect(card(el).querySelector('button')).toBeNull();
    });

    it('updates live as the player plays', async () => {
      campaigns.add(withBob());
      const { fixture, el } = await render();
      expect(meter(el, 0)).toBe('9');
      characters.setDoc({
        ...bobsCharacter(),
        resources: { health: 4, magicka: null, fatigue: null },
        tempHealth: 2,
      } as never);
      fixture.detectChanges();
      expect(meter(el, 0)).toBe('4');
      expect(card(el).textContent).toContain('+2 temporary');
    });

    it('at 0 Health shows the death saves, Stable or Dead, and the automatic conditions', async () => {
      campaigns.add(withBob());
      characters.docs.set('char-bob', {
        ...bobsCharacter(),
        resources: { health: 0, magicka: null, fatigue: null },
        deathSaves: { successes: 1, failures: 2, massive: false },
      } as never);
      const { fixture, el } = await render();
      expect(card(el).querySelector('.card')!.classList).toContain('down');
      expect(card(el).querySelector('.status')!.textContent).toContain('Dying');
      expect(card(el).querySelectorAll('.pip.on:not(.fail)')).toHaveLength(1);
      expect(card(el).querySelectorAll('.pip.fail.on')).toHaveLength(2);
      const badges = card(el).querySelector('app-badge-strip')!.textContent!;
      expect(badges).toContain('Unconscious');
      expect(badges).toContain('Prone');

      characters.setDoc({
        ...bobsCharacter(),
        resources: { health: 0, magicka: null, fatigue: 0 },
        deathSaves: { successes: 3, failures: 0, massive: false },
      } as never);
      fixture.detectChanges();
      expect(card(el).querySelector('.status')!.textContent).toContain('Stable');
      expect(card(el).querySelector('app-badge-strip')!.textContent).toContain('Collapsed');

      characters.setDoc({
        ...bobsCharacter(),
        resources: { health: 0, magicka: null, fatigue: null },
        deathSaves: { successes: 0, failures: 3, massive: true },
      } as never);
      fixture.detectChanges();
      expect(card(el).querySelector('.status')!.textContent).toContain('Dead');
      expect(card(el).textContent).toContain('Massive damage');
    });

    it('shows added conditions and defenses as badges', async () => {
      campaigns.add(withBob());
      characters.docs.set('char-bob', {
        ...bobsCharacter(),
        conditions: [{ id: 'blinded', source: 'Ash', duration: null }],
        addedDefenses: [
          {
            id: 'd1',
            defense: 'weakness',
            type: 'fire',
            source: null,
            duration: null,
            resistEffect: false,
          },
        ],
      } as never);
      const { el } = await render();
      const badges = card(el).querySelector('app-badge-strip')!.textContent!;
      expect(badges).toContain('Blinded');
      expect(badges).toContain('Weakness to Fire');
    });

    it('stops watching a character that leaves the party', async () => {
      campaigns.add(withBob());
      const { fixture, el } = await render();
      expect(characters.watchers('char-bob')).toBe(1);
      campaigns.add(testCampaign());
      fixture.detectChanges();
      expect(characters.watchers('char-bob')).toBe(0);
      expect(el.querySelector('app-party-card')).toBeNull();
    });

    it("says so when a character can't be read", async () => {
      campaigns.add(withBob());
      const { fixture, el } = await render();
      characters.failWatch('char-bob', { code: 'permission-denied' });
      fixture.detectChanges();
      expect(el.querySelector('.party')!.textContent).toContain("Couldn't read Bob's character.");
      expect(button(el, 'Remove')).toBeDefined();
    });
  });

  it('Give item opens the dialog for that player and says what was offered', async () => {
    campaigns.add(
      testCampaign({ members: { bob: { characterId: 'char-bob', playerName: 'Bob' } } }),
    );
    const give = vi
      .spyOn(TestBed.inject(GiveDialogService), 'give')
      .mockResolvedValue('Offered Iron Dagger to Vivec.');
    const { fixture, el } = await render();
    button(el, 'Give item').click();
    await fixture.whenStable();
    expect(give).toHaveBeenCalledWith({
      campaignId: 'camp-1',
      party: [{ playerId: 'bob', characterId: 'char-bob', name: 'Vivec' }],
      to: 'bob',
    });
    expect(el.textContent).toContain('Offered Iron Dagger to Vivec.');
  });

  it('makes a new code after asking', async () => {
    campaigns.add(testCampaign());
    const { fixture, el } = await render();
    button(el, 'New code').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaigns.calls.some((c) => c.startsWith('newCode('))).toBe(true);
    expect(el.querySelector('.code')?.textContent).not.toContain('ABC 234');
  });

  it('saves the settings', async () => {
    campaigns.add(testCampaign());
    const { fixture, el } = await render();
    const name = el.querySelector<HTMLInputElement>('input[id$="-name"]')!;
    name.value = 'The Blight';
    name.dispatchEvent(new Event('input'));
    button(el, 'Save settings').click();
    await fixture.whenStable();
    expect(campaigns.calls).toContain('saveSettings(The Blight)');
  });

  it('deletes the campaign after its name is typed, then goes to the dashboard', async () => {
    campaigns.add(testCampaign());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const { fixture, el } = await render();
    button(el, 'Delete campaign').click();
    await fixture.whenStable();
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ requireText: expect.objectContaining({ value: 'The Red Year' }) }),
    );
    expect(campaigns.calls).toContain('deleteCampaign(camp-1)');
    expect(navigate).toHaveBeenCalledWith(['/dashboard']);
    expect(TestBed.inject(NoticeService).take()).toBe('The Red Year was deleted.');
  });

  it('shows why an action failed', async () => {
    campaigns.add(testCampaign());
    campaigns.setRequest(testRequest());
    campaigns.failNext = Object.assign(new Error('denied'), { code: 'permission-denied' });
    const { fixture, el } = await render();
    button(el, 'Decline').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain("didn't work");
  });
});
