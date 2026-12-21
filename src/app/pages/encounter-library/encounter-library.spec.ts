import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeCampaignBackend, FakePreparedBackend, testCampaign } from '../../campaigns/testing';
import { AuthService } from '../../core/auth.service';
import { PickDialogService } from '../../encounters/pick-dialog';
import { AppUser, PreparedEncounter, WithId } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { PreparedBackend } from '../../services/prepared-backend';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { EncounterLibraryPage } from './encounter-library';

describe('EncounterLibraryPage (/encounters)', () => {
  const dm = { uid: 'dm', displayName: 'Dmitri', email: 'd@example.com', emailVerified: true };
  const library = { uid: 'dm' };
  let prepared: FakePreparedBackend;
  let campaigns: FakeCampaignBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let pick: ReturnType<typeof vi.fn>;

  const item = (over: Partial<WithId<PreparedEncounter>> = {}): WithId<PreparedEncounter> => ({
    id: 'lib-1',
    name: 'Ambush at the Foyada',
    notes: 'Ridge',
    enemies: [
      {
        sourceKey: 'creature:cliff-racer',
        baseName: 'Cliff Racer',
        color: 'beasts',
        name: null,
        shown: false,
      },
      {
        sourceKey: 'creature:cliff-racer',
        baseName: 'Cliff Racer',
        color: 'beasts',
        name: null,
        shown: true,
      },
    ],
    createdAt: null,
    updatedAt: null,
    ...over,
  });

  beforeEach(() => {
    prepared = new FakePreparedBackend();
    campaigns = new FakeCampaignBackend();
    confirm = { ask: vi.fn(async () => true) };
    pick = vi.fn(async () => null);
    TestBed.configureTestingModule({
      imports: [EncounterLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal<AppUser | null>(dm as AppUser) } },
        { provide: PreparedBackend, useValue: prepared.asBackend() },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: ConfirmService, useValue: confirm },
        { provide: PickDialogService, useValue: { pick } },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(EncounterLibraryPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { el, settle };
  }
  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent!.trim().startsWith(text),
    )!;

  it('says when the library is empty', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('No encounters in your library yet');
  });

  it('lists encounters with their summary and notes', async () => {
    prepared.put(library, item());
    const { el } = await render();
    expect(el.querySelector('h2')!.textContent).toContain('Ambush at the Foyada');
    expect(el.textContent!.replace(/\s+/g, ' ')).toContain('2 Cliff Racer · 1 shown to players');
    expect(el.querySelector('.notes')!.textContent).toContain('Ridge');
  });

  it('shows the summary names in their saved colours; older ones without a colour neutral', async () => {
    prepared.put(library, item());
    prepared.put(
      library,
      item({
        id: 'lib-old',
        name: 'Older',
        enemies: [
          {
            sourceKey: 'creature:ash-ghoul',
            baseName: 'Ash Ghoul',
            color: null,
            name: null,
            shown: false,
          },
        ],
      }),
    );
    const { el } = await render();
    const parts = [...el.querySelectorAll('app-enemy-summary span')].map((s) => [
      s.textContent!.trim(),
      s.className.trim(),
    ]);
    expect(parts).toEqual(
      expect.arrayContaining([
        ['2 Cliff Racer', 'part bestiary-beasts'],
        ['1 Ash Ghoul', 'part'],
      ]),
    );
  });

  it('copies one to a campaign the DM runs (only active ones are offered): a separate copy', async () => {
    prepared.put(library, item());
    campaigns.add(testCampaign({ id: 'c-red', name: 'The Red Year' }));
    campaigns.add(testCampaign({ id: 'c-old', name: 'Old', status: 'deleting' }));
    campaigns.add(testCampaign({ id: 'c-other', name: 'Not mine', dmId: 'someone' }));
    pick.mockResolvedValueOnce('c-red');
    const { el, settle } = await render();
    button(el, 'Copy to campaign').click();
    await settle();
    expect(pick.mock.calls[0][0].items).toEqual([{ id: 'c-red', label: 'The Red Year' }]);
    const copies = prepared.itemsOf({ campaignId: 'c-red' });
    expect(copies.map((c) => c.name)).toEqual(['Ambush at the Foyada']);
    expect(copies[0].enemies).not.toBe(prepared.itemsOf(library)[0].enemies);
    expect(el.textContent).toContain('copied to The Red Year');
  });

  it('duplicates, and deletes after asking', async () => {
    prepared.put(library, item());
    const { el, settle } = await render();
    button(el, 'Duplicate').click();
    await settle();
    expect(
      prepared
        .itemsOf(library)
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Ambush at the Foyada', 'Ambush at the Foyada (copy)']);
    confirm.ask.mockResolvedValueOnce(false);
    button(el, 'Delete').click();
    await settle();
    expect(prepared.itemsOf(library)).toHaveLength(2);
    button(el, 'Delete').click();
    await settle();
    expect(prepared.itemsOf(library)).toHaveLength(1);
  });

  it('shows why a change failed', async () => {
    prepared.put(library, item());
    prepared.failNext = Object.assign(new Error('x'), { code: 'permission-denied' });
    const { el, settle } = await render();
    button(el, 'Duplicate').click();
    await settle();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain("Duplicating didn't work");
  });
});
