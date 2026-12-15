import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { FakeCampaignBackend, testCampaign, testRequest } from '../../campaigns/testing';
import { NoticeService } from '../../core/notice.service';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { buildCharacter } from '../character-creation/logic/finish';
import { completeChoices, testData } from '../character-creation/logic/testing';
import { CampaignPage } from './campaign';

describe('CampaignPage', () => {
  let campaigns: FakeCampaignBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };
  const bobsCharacter = {
    ...buildCharacter(completeChoices({ name: 'Vivec' }), 'bob', testData),
    id: 'char-bob',
    campaignId: 'camp-1',
    createdAt: null,
    updatedAt: null,
  };

  beforeEach(() => {
    campaigns = new FakeCampaignBackend();
    confirm = { ask: vi.fn(async () => true) };
    TestBed.configureTestingModule({
      imports: [CampaignPage],
      providers: [
        provideRouter([]),
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: CharacterBackend, useValue: { get: vi.fn(async () => bobsCharacter) } },
        { provide: ConfirmService, useValue: confirm },
        {
          provide: RulesDataService,
          useValue: {
            load: (file: string) =>
              of(file === 'races' ? { races: testData.races } : { classes: testData.classes }),
          },
        },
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
    for (const name of ['Initiative', 'Bestiary', 'Items', 'Journal']) {
      expect(el.querySelector('.coming')?.textContent).toContain(name);
      expect(button(el, name)).toBeUndefined();
    }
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
    expect(el.querySelector('.rows')?.textContent).toContain('Vivec');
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
