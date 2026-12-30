import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { AppUser, CharacterDoc, WithId } from '../../models';
import { CharacterBackend } from '../../services/character-backend';
import { CampaignBackend } from '../../services/campaign-backend';
import { FakeCampaignBackend, testCampaign, testRequest } from '../../campaigns/testing';
import { NoticeService } from '../../core/notice.service';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { buildCharacter } from '../character-creation/logic/finish';
import { completeChoices, testData } from '../character-creation/logic/testing';
import { DashboardPage } from './dashboard';

const alice: AppUser = { uid: 'alice', displayName: 'Alice', email: 'a@x', emailVerified: true };

function draft(id: string, name: string, edited: string): WithId<CharacterDoc> {
  return {
    ...completeChoices({ name, currentStep: 'attributes', furthestStep: 'skills' }),
    id,
    status: 'draft',
    ownerId: 'alice',
    campaignId: null,
    updatedAt: new Date(edited),
  };
}

const active: WithId<CharacterDoc> = {
  ...buildCharacter(completeChoices({ name: 'Vivec' }), 'alice', testData),
  id: 'done',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

describe('DashboardPage', () => {
  let backend: {
    listMine: ReturnType<typeof vi.fn>;
    deleteCharacter: ReturnType<typeof vi.fn>;
  };
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let campaigns: FakeCampaignBackend;
  let user: ReturnType<typeof signal<AppUser | null>>;

  beforeEach(() => {
    user = signal<AppUser | null>(alice);
    backend = {
      listMine: vi.fn(async () => [
        draft('old', 'Old draft', '2026-01-02'),
        active,
        draft('new', '', '2026-03-01'),
      ]),
      deleteCharacter: vi.fn(async () => {}),
    };
    confirm = { ask: vi.fn(async () => true) };
    campaigns = new FakeCampaignBackend();
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user } },
        { provide: CharacterBackend, useValue: backend },
        { provide: ConfirmService, useValue: confirm },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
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
    const fixture = TestBed.createComponent(DashboardPage);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const rows = (el: HTMLElement) => [...el.querySelectorAll('.character:not(.campaign-item)')];

  it('lists the user’s characters, most recently edited first', async () => {
    const { el } = await render();
    expect(backend.listMine).toHaveBeenCalledWith('alice');
    expect(rows(el).map((r) => r.querySelector('.character-name')?.textContent?.trim())).toEqual([
      'Unnamed character',
      'Old draft',
      'Vivec',
    ]);
  });

  it('marks drafts with a badge, the step reached and Continue / Delete', async () => {
    const { el } = await render();
    const row = rows(el)[1];
    expect(row.querySelector('.badge')?.textContent).toContain('Draft');
    expect(row.textContent).toContain('Step 5 of 7: Skills');
    expect(row.textContent).toContain('Edited');
    expect(row.textContent).toContain('High Elf Mage');
    expect(row.querySelector('a.button')?.getAttribute('href')).toBe('/characters/old/create');
  });

  it('links finished characters to their sheet, without a badge', async () => {
    const { el } = await render();
    const row = rows(el)[2];
    expect(row.querySelector('.badge')).toBeNull();
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/characters/done');
    expect(row.textContent).toContain('Level 1 High Elf Mage');
  });

  it('shows the portrait of the race and sex, and the class in its colour', async () => {
    const { el } = await render();
    const portrait = rows(el)[2].querySelector('img')!;
    expect(portrait.getAttribute('src')).toBe('/images/races/High_Elf_male.svg');
    expect(portrait.alt).toBe('High Elf, male');
    expect(rows(el)[2].querySelector('.class-mage')?.textContent).toContain('Mage');
  });

  it('leaves the portrait out while a draft has no race or sex', async () => {
    backend.listMine.mockResolvedValueOnce([{ ...draft('d', 'D', '2026-01-02'), sex: null }]);
    const { el } = await render();
    expect(rows(el)[0].querySelector('img')).toBeNull();
  });

  it('deletes a draft (and its inventory) after a simple confirm', async () => {
    const { fixture, el } = await render();
    rows(el)[1].querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Delete this draft?' }),
    );
    expect(confirm.ask.mock.calls[0][0].requireText).toBeUndefined();
    expect(backend.deleteCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'old', status: 'draft' }),
    );
    expect(rows(el)).toHaveLength(2);
  });

  it('keeps the draft when the player cancels', async () => {
    confirm.ask.mockResolvedValueOnce(false);
    const { fixture, el } = await render();
    rows(el)[1].querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(backend.deleteCharacter).not.toHaveBeenCalled();
    expect(rows(el)).toHaveLength(3);
  });

  it('asks for the name before deleting a finished character', async () => {
    const { fixture, el } = await render();
    const remove = rows(el)[2].querySelector<HTMLButtonElement>('button')!;
    expect(remove.textContent).toContain('Delete');
    expect(remove.textContent).toContain('Vivec');
    remove.click();
    await fixture.whenStable();
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Delete Vivec?',
        requireText: { label: 'Type "Vivec" to confirm', value: 'Vivec' },
      }),
    );
    expect(backend.deleteCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'done', status: 'active' }),
    );
    expect(rows(el)).toHaveLength(2);
  });

  it('keeps the character and shows an error when deleting fails', async () => {
    backend.deleteCharacter.mockRejectedValueOnce(new Error('offline'));
    const { fixture, el } = await render();
    rows(el)[2].querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(rows(el)).toHaveLength(3);
    expect(el.querySelector('[role=alert]')?.textContent).toContain("Couldn't delete Vivec:");
  });

  it('finishes a deletion that stopped halfway without asking again', async () => {
    const halfDeleted = { ...active, status: 'deleting' } as WithId<CharacterDoc>;
    backend.listMine.mockResolvedValueOnce([halfDeleted]);
    const { fixture, el } = await render();
    expect(rows(el)[0].textContent).toContain('Being deleted');
    expect(rows(el)[0].querySelector('a')).toBeNull();
    const button = rows(el)[0].querySelector<HTMLButtonElement>('button')!;
    expect(button.textContent).toContain('Finish deleting');
    button.click();
    await fixture.whenStable();
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(backend.deleteCharacter).toHaveBeenCalledWith(halfDeleted);
    expect(rows(el)).toHaveLength(0);
  });

  it('shows the empty state when there are no characters', async () => {
    backend.listMine.mockResolvedValueOnce([]);
    const { el } = await render();
    expect(el.textContent).toContain('You have no characters yet.');
  });

  it('offers Try again when loading fails', async () => {
    backend.listMine.mockRejectedValueOnce(new Error('offline'));
    const { el } = await render();
    expect(el.querySelector('[role=alert]')?.textContent).toContain("Couldn't load");
  });

  it('does not query for unverified users', async () => {
    user.set({ ...alice, emailVerified: false });
    const { el } = await render();
    expect(backend.listMine).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Verify your email');
    expect(el.querySelector('a[href="/armory"]')).toBeNull();
  });

  describe('campaigns', () => {
    it('lists the campaigns the user runs with their player count', async () => {
      campaigns.add(
        testCampaign({
          dmId: 'alice',
          members: { bob: { characterId: 'x', playerName: 'Bob' } },
        }),
      );
      const { el } = await render();
      const row = el.querySelector('.campaign-item')!;
      expect(row.querySelector('a')?.getAttribute('href')).toBe('/campaigns/camp-1');
      expect(row.textContent).toContain('The Red Year');
      expect(row.textContent).toContain('1 / 4 players');
    });

    it('links to the library, the custom items and the Armory', async () => {
      const { el } = await render();
      expect(
        [...el.querySelectorAll('.campaign-links a')].map((a) => [
          a.textContent,
          a.getAttribute('href'),
        ]),
      ).toEqual([
        ['Create a campaign', '/campaigns/new'],
        ['Encounter library', '/encounters'],
        ['Custom items', '/items'],
        ['Armory', '/armory'],
      ]);
    });

    it('says so when the user runs none', async () => {
      const { el } = await render();
      expect(el.textContent).toContain("You aren't running any campaigns yet.");
    });

    it("shows a character's campaign, or its pending request", async () => {
      campaigns.add(testCampaign({ id: 'camp-1', name: 'The Red Year' }));
      backend.listMine.mockResolvedValueOnce([
        { ...active, id: 'member', campaignId: 'camp-1' },
        { ...active, id: 'asking', name: 'Asking' },
      ]);
      campaigns.setRequest(testRequest({ characterId: 'asking', campaignName: 'Ashlands' }));
      const { el } = await render();
      const lines = rows(el).map((r) => r.querySelector('.campaign-line')?.textContent?.trim());
      expect(lines).toEqual(['Campaign: The Red Year', 'Request sent: Ashlands']);
    });

    it('shows a notice from the previous page once', async () => {
      TestBed.inject(NoticeService).show('The Red Year was deleted.');
      const { el } = await render();
      expect(el.querySelector('.notice')?.textContent).toContain('The Red Year was deleted.');
    });
  });
});
