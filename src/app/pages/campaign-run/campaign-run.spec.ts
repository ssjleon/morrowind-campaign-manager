import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import creaturesJson from '../../../../public/data/creatures.json';
import { FakeCampaignBackend, FakeInitiativeBackend, testCampaign } from '../../campaigns/testing';
import { CampaignBackend } from '../../services/campaign-backend';
import { InitiativeBackend } from '../../services/initiative-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../shared/dice-random';
import { testCharacter } from '../character-sheet/logic/testing';
import { sheetProviders } from '../character-sheet/sheet-testing';
import { CampaignRunPage } from './campaign-run';
import { ordinal } from './encounter-store';

describe('CampaignRunPage (the DM screen)', () => {
  let campaigns: FakeCampaignBackend;
  let initiative: FakeInitiativeBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.clear();
    campaigns = new FakeCampaignBackend();
    initiative = new FakeInitiativeBackend();
    confirm = { ask: vi.fn(async () => true) };
    const fakes = sheetProviders();
    fakes.backend.docs.set('char-bob', {
      ...testCharacter({ name: 'Vivec' }, { ownerId: 'bob', campaignId: 'camp-1' }),
      id: 'char-bob',
    });
    fakes.backend.docs.set('char-cy', {
      ...testCharacter({ name: 'Almalexia' }, { ownerId: 'cy', campaignId: 'camp-1' }),
      id: 'char-cy',
    });
    const files = { ...fakes.files, creatures: creaturesJson };
    TestBed.configureTestingModule({
      imports: [CampaignRunPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: InitiativeBackend, useValue: initiative.asBackend() },
        { provide: ConfirmService, useValue: confirm },
        {
          provide: RulesDataService,
          useValue: { load: (f: string) => of(files[f as keyof typeof files]) },
        },
        // Every d20 shows 14.
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
    campaigns.add(
      testCampaign({
        members: {
          bob: { characterId: 'char-bob', playerName: 'Bob' },
          cy: { characterId: 'char-cy', playerName: 'Cy' },
        },
      }),
    );
  });

  async function render() {
    const fixture = TestBed.createComponent(CampaignRunPage);
    fixture.componentRef.setInput('id', 'camp-1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, el, settle };
  }

  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent!.trim().startsWith(text),
    )!;
  const rows = (el: HTMLElement) =>
    [...el.querySelectorAll('app-order-panel li.row')].map(
      (li) =>
        `${li.querySelector('.value')!.textContent!.trim()} ${li.querySelector('.name')!.textContent!.trim()}`,
    );
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('shows the party and no encounter at first; no turn or round controls anywhere', async () => {
    const { el } = await render();
    expect(el.querySelector('h1')!.textContent).toContain('The Red Year');
    expect(el.textContent).toContain('No encounter');
    expect(el.querySelectorAll('app-party-card').length).toBe(2);
    for (const text of ['Next turn', 'Round', 'Current turn']) {
      expect(el.textContent).not.toContain(text);
    }
  });

  it('starts an encounter, then lists the party as not rolled yet', async () => {
    const { el, settle } = await render();
    button(el, 'Start encounter').click();
    await settle();
    expect(initiative.calls).toEqual(['startEncounter']);
    expect(el.textContent).toContain('Encounter running');
    const notRolled = el.querySelector('app-not-rolled')!;
    expect(notRolled.textContent).toContain('Almalexia');
    expect(notRolled.textContent).toContain('Vivec');
    expect(notRolled.textContent).toContain('not rolled yet');
  });

  it("types a player's number: set by the DM, out of Not rolled yet", async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const { el, settle } = await render();
    const form = [...el.querySelectorAll('app-not-rolled form')].find((f) =>
      f.textContent!.includes('Vivec'),
    )!;
    type(form.querySelector('input')!, '120');
    button(form, 'Add').click();
    await settle();
    expect(el.querySelector('app-not-rolled')!.textContent).toContain('from -20 to 99');
    type(form.querySelector('input')!, '16');
    button(form, 'Add').click();
    await settle();
    expect(initiative.entries.get('char-bob')).toMatchObject({
      value: 16,
      dmSet: true,
      ownerId: 'bob',
    });
    expect(rows(el)).toEqual(['16 Vivec']);
    expect(el.querySelector('app-not-rolled')!.textContent).not.toContain('Vivec');
  });

  it('adds enemies from the Bestiary: rolled, numbered and hidden from players', async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const { el, settle } = await render();
    const add = el.querySelector('app-add-enemies')!;
    type(add.querySelector('input[type="search"]')!, 'cliff');
    await settle();
    button(add, 'Cliff Racer').click();
    await settle();
    type(add.querySelector('input[type="number"]')!, '2');
    button(add, 'Roll initiative and add').click();
    await settle();
    expect(initiative.calls).toEqual(['addEnemies(2)']);
    const names = [...initiative.details.values()].map((d) => d.name);
    expect(names).toEqual(['Cliff Racer 1', 'Cliff Racer 2']);
    expect(
      [...initiative.entries.values()].every((e) => e.kind === 'enemy' && e.name === null),
    ).toBe(true);
    // d20 14 + the Cliff Racer's Agility mod.
    const value = [...initiative.entries.values()][0].value;
    expect(rows(el)).toEqual([`${value} Cliff Racer 1`, `${value} Cliff Racer 2`]);
    expect(el.querySelector('app-order-panel')!.textContent).toContain('players see Enemy 1');
  });

  it('reveals an enemy, moves it with the keyboard buttons, sorts and removes', async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    initiative.entries.set('e1', {
      id: 'e1',
      kind: 'enemy',
      name: null,
      enemyNo: 1,
      value: 5,
      order: 1024,
      updatedAt: null,
    });
    initiative.entries.set('char-bob', {
      id: 'char-bob',
      kind: 'character',
      characterId: 'char-bob',
      ownerId: 'bob',
      name: 'Vivec',
      value: 12,
      order: 2048,
      dmSet: false,
      updatedAt: null,
    });
    initiative.details.set('e1', {
      id: 'e1',
      name: 'Kagouti',
      baseName: 'Kagouti',
      sourceKey: 'creature:kagouti',
      initiativeMod: 1,
      advantage: false,
      updatedAt: null,
    });
    const { el, settle } = await render();
    expect(rows(el)).toEqual(['5 Kagouti', '12 Vivec']);

    const reveal = el.querySelector<HTMLInputElement>('app-order-panel .reveal input')!;
    reveal.click();
    await settle();
    expect(initiative.entries.get('e1')).toMatchObject({ name: 'Kagouti' });

    button(el.querySelector('app-order-panel')!, 'Move down').click();
    await settle();
    expect(rows(el)).toEqual(['12 Vivec', '5 Kagouti']);
    expect(el.querySelector('.status')!.textContent).toContain('Kagouti moved to 2nd');

    button(el.querySelector('app-order-panel')!, 'Move down').click(); // Vivec down again
    await settle();
    expect(rows(el)).toEqual(['5 Kagouti', '12 Vivec']);
    button(el, 'Sort by initiative').click();
    await settle();
    expect(rows(el)).toEqual(['12 Vivec', '5 Kagouti']);

    const kagouti = [...el.querySelectorAll('app-order-panel li.row')][1];
    button(kagouti, 'Remove').click();
    await settle();
    expect(rows(el)).toEqual(['12 Vivec']);
    expect(initiative.details.size).toBe(0);
  });

  it("edits a character's number: it moves and counts as set by the DM", async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    initiative.entries.set('char-bob', {
      id: 'char-bob',
      kind: 'character',
      characterId: 'char-bob',
      ownerId: 'bob',
      name: 'Vivec',
      value: 12,
      order: 1024,
      dmSet: false,
      updatedAt: null,
    });
    const { el, settle } = await render();
    button(el.querySelector('app-order-panel')!, 'Edit').click();
    await settle();
    expect(el.textContent).toContain("the player can't replace it");
    type(el.querySelector<HTMLInputElement>('.edit input[type="number"]')!, '19');
    button(el.querySelector('.edit')!, 'Save').click();
    await settle();
    expect(initiative.entries.get('char-bob')).toMatchObject({ value: 19, dmSet: true });
    expect(el.textContent).toContain('number set by you');
  });

  it('asks before ending the encounter, and keeps it when cancelled', async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const { el, settle } = await render();
    confirm.ask.mockResolvedValueOnce(false);
    button(el, 'End encounter').click();
    await settle();
    expect(initiative.calls).toEqual([]);
    button(el, 'End encounter').click();
    await settle();
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'End the encounter?' }),
    );
    expect(initiative.calls).toEqual(['endEncounter']);
    expect(el.textContent).toContain('No encounter');
  });

  it('shows why an action failed', async () => {
    const { el, settle } = await render();
    initiative.failNext = Object.assign(new Error('denied'), { code: 'permission-denied' });
    button(el, 'Start encounter').click();
    await settle();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain(
      "Starting the encounter didn't work",
    );
  });

  it('says when the campaign is gone', async () => {
    campaigns.campaigns.clear();
    const { el } = await render();
    expect(el.textContent).toContain('Campaign not found');
  });

  it('writes positions as ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '101st',
    ]);
  });
});
