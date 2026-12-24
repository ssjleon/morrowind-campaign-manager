import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { FakeCampaignBackend, testCampaign, testRequest } from '../../campaigns/testing';
import { AuthService } from '../../core/auth.service';
import { AppUser, CharacterDoc, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { buildCharacter } from '../character-creation/logic/finish';
import { completeChoices, testData } from '../character-creation/logic/testing';
import { JoinPage } from './join';

const alice: AppUser = { uid: 'alice', displayName: 'Alice', email: 'a@x', emailVerified: true };

function character(id: string, name: string, extra: Partial<CharacterDoc> = {}) {
  return {
    ...buildCharacter(completeChoices({ name }), 'alice', testData),
    id,
    createdAt: null,
    updatedAt: null,
    ...extra,
  } as WithId<CharacterDoc>;
}

describe('JoinPage', () => {
  let campaigns: FakeCampaignBackend;
  let mine: WithId<CharacterDoc>[];
  let user: ReturnType<typeof signal<AppUser | null>>;

  beforeEach(() => {
    campaigns = new FakeCampaignBackend();
    campaigns.add(testCampaign());
    user = signal<AppUser | null>(alice);
    mine = [
      character('free', 'Manami'),
      character('member', 'Vivec', { campaignId: 'other' }),
      character('asking', 'Almalexia'),
      {
        ...completeChoices({ name: 'Sketch' }),
        id: 'draft',
        status: 'draft',
        ownerId: 'alice',
        campaignId: null,
        updatedAt: null,
      },
    ];
    campaigns.setRequest(testRequest({ characterId: 'asking', campaignName: 'Ashlands' }));
    TestBed.configureTestingModule({
      imports: [JoinPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user } },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: CharacterBackend, useValue: { listMine: vi.fn(async () => mine) } },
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

  async function render(code?: string) {
    const fixture = TestBed.createComponent(JoinPage);
    if (code) fixture.componentRef.setInput('code', code);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('an invite link shows the campaign and which characters may ask', async () => {
    const { el } = await render('ABC234');
    expect(el.textContent).toContain('The Red Year');
    expect(el.textContent).toContain('Spells are bought in town only.');
    const radio = (id: string) => el.querySelector<HTMLInputElement>(`#join-${id}`)!;
    expect(radio('free').disabled).toBe(false);
    expect(radio('member').disabled).toBe(true);
    expect(radio('asking').disabled).toBe(true);
    expect(radio('draft').disabled).toBe(true);
    expect(el.querySelector('#join-problem-member')?.textContent).toContain(
      'already in a campaign',
    );
    expect(el.querySelector('#join-problem-asking')?.textContent).toContain('Ashlands');
    expect(el.querySelector('#join-problem-draft')?.textContent).toContain("drafts can't join");
    const create = [...el.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Create a new character'),
    );
    expect(create?.getAttribute('href')).toBe('/characters/new?join=ABC234');
  });

  it('a second character of the same player is refused before Send request', async () => {
    mine = [character('free', 'Manami'), character('in', 'Vivec', { campaignId: 'camp-1' })];
    const { el } = await render('ABC234');
    expect(el.querySelector<HTMLInputElement>('#join-free')!.disabled).toBe(true);
    expect(el.querySelector('#join-problem-free')?.textContent).toContain(
      'You already have a character in this campaign',
    );
    // A new character would be refused too, so it isn't offered.
    expect(el.textContent).not.toContain('Create a new character');
    expect(el.querySelector('form:not(.code-form) > p')?.textContent).toBe(
      'You already have a character in this campaign.',
    );
  });

  it('sends the request for the picked character', async () => {
    const { fixture, el } = await render('ABC234');
    el.querySelector<HTMLInputElement>('#join-free')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button[type=submit].button-primary')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaigns.calls).toContain('sendRequest(free)');
    expect(el.textContent).toContain('Manami asked to join The Red Year');
  });

  it('a wrong or old code says so', async () => {
    const { fixture, el } = await render();
    const input = el.querySelector<HTMLInputElement>('#join-code')!;
    input.value = 'zzz 999';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('.code-form button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('#join-code-error')?.textContent).toContain(
      'No campaign has this code',
    );
  });

  it("the DM's own campaign: no characters to pick", async () => {
    campaigns.add(testCampaign({ dmId: 'alice' }));
    const { el } = await render('ABC234');
    expect(el.textContent).toContain('This is your campaign');
    expect(el.querySelector('#join-free')).toBeNull();
  });

  it('a full campaign refuses every character', async () => {
    campaigns.add(
      testCampaign({
        maxPlayers: 1,
        members: { bob: { characterId: 'b', playerName: 'Bob' } },
      }),
    );
    const { el } = await render('ABC234');
    expect(el.querySelector<HTMLInputElement>('#join-free')!.disabled).toBe(true);
    expect(el.querySelector('#join-problem-free')?.textContent).toContain('full');
  });
});
