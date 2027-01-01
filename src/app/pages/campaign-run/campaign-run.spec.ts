import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import creaturesJson from '../../../../public/data/creatures.json';
import {
  FakeCampaignBackend,
  FakeInitiativeBackend,
  FakePreparedBackend,
  testCampaign,
} from '../../campaigns/testing';
import { PickDialogService } from '../../encounters/pick-dialog';
import { LootDialogService } from '../../items/loot-dialog';
import { PreparedEncounter, PreparedEnemy } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { InitiativeBackend } from '../../services/initiative-backend';
import { PreparedBackend } from '../../services/prepared-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../shared/dice-random';
import { testCharacter } from '../character-sheet/logic/testing';
import { FakeSheetBackend, sheetProviders } from '../character-sheet/sheet-testing';
import { CampaignRunPage } from './campaign-run';
import { ordinal } from './encounter-store';

describe('CampaignRunPage (the DM screen)', () => {
  let campaigns: FakeCampaignBackend;
  let initiative: FakeInitiativeBackend;
  let confirm: { ask: ReturnType<typeof vi.fn>; choose: ReturnType<typeof vi.fn> };
  let prepared: FakePreparedBackend;
  let pick: ReturnType<typeof vi.fn>;
  let loaded: string[];

  beforeEach(() => {
    localStorage.clear();
    campaigns = new FakeCampaignBackend();
    initiative = new FakeInitiativeBackend();
    confirm = { ask: vi.fn(async () => true), choose: vi.fn(async () => null) };
    prepared = new FakePreparedBackend();
    pick = vi.fn(async () => null);
    const fakes = sheetProviders();
    fakes.backend.docs.set('char-bob', {
      ...testCharacter({ name: 'Vivec' }, { ownerId: 'bob', campaignId: 'camp-1' }),
      id: 'char-bob',
    });
    fakes.backend.docs.set('char-cy', {
      ...testCharacter({ name: 'Almalexia' }, { ownerId: 'cy', campaignId: 'camp-1' }),
      id: 'char-cy',
    });
    loaded = [];
    const files = { ...fakes.files, creatures: creaturesJson };
    TestBed.configureTestingModule({
      imports: [CampaignRunPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: InitiativeBackend, useValue: initiative.asBackend() },
        { provide: ConfirmService, useValue: confirm },
        { provide: PreparedBackend, useValue: prepared.asBackend() },
        { provide: PickDialogService, useValue: { pick } },
        {
          provide: RulesDataService,
          useValue: {
            load: (f: string) => {
              loaded.push(f);
              return of(files[f as keyof typeof files]);
            },
          },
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
        `${li.querySelector('.value')!.textContent!.trim()} ${li.querySelector('.name')!.firstChild!.textContent!.trim()}`,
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

  it('opens the Armory over a running encounter, and Close returns to it', async () => {
    const { fixture, el, settle } = await render();
    document.body.append(el);
    button(el, 'Start encounter').click();
    await settle();
    const calls = [...initiative.calls];
    expect(loaded).not.toContain('items');

    const open = button(el, 'Armory');
    open.focus();
    open.click();
    await new Promise((done) => setTimeout(done));
    await settle();
    const dialog = document.querySelector('app-armory-dialog')!;
    expect(loaded).toContain('items');
    expect(dialog.querySelectorAll('.results .row').length).toBe(50);
    expect(el.querySelector('app-order-panel')).not.toBeNull();
    expect(el.textContent).toContain('Encounter running');

    button(dialog, 'Close').click();
    await new Promise((done) => setTimeout(done));
    await settle();
    expect(document.querySelector('app-armory-dialog')).toBeNull();
    expect(document.activeElement).toBe(open);
    expect(initiative.calls).toEqual(calls);
    fixture.destroy();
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
    type(add.querySelector('form.add input[type="number"]')!, '2');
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

  it("adds an NPC template with a race: its name, Health and stat block; hidden stays 'Enemy'", async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const { el, settle } = await render();
    const add = el.querySelector('app-add-enemies')!;
    const pick = async (name: string) => {
      type(add.querySelector('input[type="search"]')!, name);
      await settle();
      [...add.querySelectorAll<HTMLButtonElement>('.pick')]
        .find((b) => b.querySelector('.name')!.textContent === name)!
        .click();
      await settle();
    };
    const choose = async (css: string, value: string) => {
      const select = add.querySelector<HTMLSelectElement>(css)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    await pick('Cliff Racer');
    expect(add.querySelector('select.race')).toBeNull();
    await pick('Guard');
    await choose('select.race', 'orc');
    button(add, 'Roll initiative and add').click();
    await settle();
    await choose('select.sex', 'female');
    button(add, 'Roll initiative and add').click();
    await settle();
    const details = [...initiative.details.values()];
    expect(details.map((d) => [d.name, d.sourceKey, d.health, d.initiativeMod])).toEqual([
      ['Orc Guard 1', 'npc:guard:1:orc:male', 97, 0],
      ['Orc Guard 2', 'npc:guard:1:orc:female', 97, 0],
    ]);
    expect(
      [...initiative.entries.values()].every((e) => e.kind === 'enemy' && e.name === null),
    ).toBe(true);
    expect(el.querySelector('app-order-panel')!.textContent).toContain(
      'Guard template · Orc, female',
    );
    // The next pick starts at "Any race".
    await pick('Bandit');
    expect(add.querySelector<HTMLSelectElement>('select.race')!.value).toBe('');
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

  describe('End while the live connection is silent', () => {
    const running = () => ({ startedAt: new Date(1), updatedAt: new Date(1), lastEnemyNo: 4 });
    const ambush = {
      id: 'prep-a',
      name: 'Ambush',
      notes: '',
      enemies: [
        {
          sourceKey: 'creature:cliff-racer',
          baseName: 'Cliff Racer',
          color: null,
          name: null,
          shown: false,
        },
      ],
      createdAt: null,
      updatedAt: null,
    };

    /** The DM screen with an encounter running, its listener silent from now on. */
    async function silent() {
      initiative.encounter = running();
      prepared.put({ campaignId: 'camp-1' }, ambush);
      const page = await render();
      initiative.silent = true;
      expect(page.el.textContent).toContain('Encounter running');
      return page;
    }

    const expectEnded = (el: HTMLElement) => {
      expect(el.querySelector('.encounter')!.textContent).toContain('No encounter');
      expect(button(el, 'Start encounter').disabled).toBe(false);
      expect(button(el, 'End encounter')).toBeUndefined();
      expect(el.querySelector('app-order-panel')).toBeNull();
      expect(el.querySelector('app-add-enemies')).toBeNull();
    };
    const expectRunning = (el: HTMLElement) => {
      expect(el.querySelector('.encounter')!.textContent).toContain('Encounter running');
      expect(el.querySelector('app-order-panel')).not.toBeNull();
    };

    it('changes the header, buttons and panels at once; a late "deleted" changes nothing', async () => {
      const { el, settle } = await silent();
      button(el, 'End encounter').click();
      await settle();
      expectEnded(el);
      expect(el.querySelector('.status')!.textContent).toContain('Encounter ended');

      initiative.catchUp();
      await settle();
      expectEnded(el);
      expect(el.querySelector('.status')!.textContent).toContain('Encounter ended');
    });

    it('keeps the encounter on the screen when End fails', async () => {
      const { el, settle } = await silent();
      initiative.failNext = new Error('refused');
      button(el, 'End encounter').click();
      await settle();
      expectRunning(el);
      expect(button(el, 'End encounter').disabled).toBe(false);
      expect(el.querySelector('.error')!.textContent).toContain("Ending the encounter didn't work");
    });

    it('Start right after End works, and stays when the listener catches up', async () => {
      const { el, settle } = await silent();
      button(el, 'End encounter').click();
      await settle();
      button(el, 'Start encounter').click();
      await settle();
      expect(initiative.calls).toEqual(['endEncounter', 'startEncounter']);
      expectRunning(el);
      initiative.catchUp();
      await settle();
      expectRunning(el);
    });

    it('Load right after End starts afresh without asking', async () => {
      const { el, settle } = await silent();
      button(el, 'End encounter').click();
      await settle();
      button(el.querySelector('app-prepared-panel')!, 'Load').click();
      await settle();
      expect(confirm.choose).not.toHaveBeenCalled();
      expect(initiative.calls).toEqual(['endEncounter', 'startEncounter', 'addEnemies(1)']);
      expect([...initiative.entries.values()]).toMatchObject([{ kind: 'enemy', enemyNo: 1 }]);
      expectRunning(el);
      expect(rows(el).length).toBe(1);
    });

    it('Replace with a prepared encounter works', async () => {
      const { el, settle } = await silent();
      confirm.choose.mockResolvedValueOnce('replace');
      button(el.querySelector('app-prepared-panel')!, 'Load').click();
      await settle();
      expect(initiative.calls).toEqual(['endEncounter', 'startEncounter', 'addEnemies(1)']);
      expect([...initiative.entries.values()]).toMatchObject([{ kind: 'enemy', enemyNo: 1 }]);
      expectRunning(el);
      initiative.catchUp();
      await settle();
      expectRunning(el);
      expect(rows(el).length).toBe(1);
    });

    it('a new encounter from another tab appears, after End or while End is still clearing', async () => {
      const { el, settle } = await silent();
      button(el, 'End encounter').click();
      await settle();
      initiative.encounter = running();
      initiative.catchUp();
      await settle();
      expectRunning(el);

      const end = initiative.endEncounter.bind(initiative);
      vi.spyOn(initiative, 'endEncounter').mockImplementationOnce(async () => {
        await end();
        initiative.encounter = running();
        initiative.catchUp();
      });
      button(el, 'End encounter').click();
      await settle();
      expect(el.querySelector('.status')!.textContent).toContain('Encounter ended');
      expectRunning(el);
    });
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

  it("a player's creature: bar, its real stat block, moves with its owner, goes with them", async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const fakes = TestBed.inject(CharacterBackend) as unknown as FakeSheetBackend;
    fakes.docs.set('char-bob', {
      ...fakes.docs.get('char-bob')!,
      effects: [
        {
          id: 'x',
          target: 'creature',
          kind: 'summon',
          sourceKey: 'creature:scamp',
          name: 'Scamp',
          color: 'daedra',
          source: 'Summon Scamp',
          magickaSpent: 5,
          lost: 4,
          temp: 0,
          duration: '10 rounds',
        },
      ],
    } as never);
    const person = (id: string, ownerId: string, name: string, value: number, order: number) =>
      initiative.entries.set(id, {
        id,
        kind: 'character',
        characterId: id,
        ownerId,
        name,
        value,
        order,
        dmSet: false,
        updatedAt: null,
      });
    person('char-bob', 'bob', 'Vivec', 12, 1);
    person('char-cy', 'cy', 'Almalexia', 5, 3);
    initiative.entries.set('char-bob~x', {
      id: 'char-bob~x',
      kind: 'creature',
      characterId: 'char-bob',
      ownerId: 'bob',
      creature: 'Scamp',
      name: 'Scamp (Vivec)',
      bar: 80,
      collapsed: true,
      color: 'daedra',
      value: 12,
      order: 2,
      updatedAt: null,
    });
    const { el, settle } = await render();
    expect(rows(el)).toEqual(['12 Vivec', '12 Scamp (Vivec)', '5 Almalexia']);
    const row = (name: string) =>
      [...el.querySelectorAll('app-order-panel li.row')].find((r) =>
        r.querySelector('.name')!.textContent!.includes(name),
      )!;
    const scamp = row('Scamp');
    expect(scamp.querySelector('app-enemy-bar .mark')!.textContent).toBe('Collapsed');
    for (const text of ['Edit', 'Damage', 'Conditions', 'Give loot', 'Re-roll']) {
      expect(button(scamp, text), text).toBeUndefined();
    }

    scamp.querySelector<HTMLButtonElement>('.name-button')!.click();
    await settle();
    const dialog = document.querySelector('app-creature-stats')!;
    const max = creaturesJson.creatures.find((c) => c.id === 'scamp')!.health;
    expect(dialog.textContent).toContain(`Health ${max - 4} / ${max}`);
    expect(dialog.textContent).toContain('Magicka 15 / 20');
    expect(dialog.textContent).toContain('Fatigue 12 / 12 · Fresh');
    expect(dialog.querySelectorAll('app-pools-form button, app-pools-form input')).toHaveLength(0);
    expect(dialog.querySelector('app-stat-block')!.textContent).toContain('Scamp (Vivec)');
    expect(dialog.querySelector('app-stat-block button')).toBeNull();
    button(dialog, 'Close').click();
    await settle();

    button(row('Vivec'), 'Move down').click();
    await settle();
    expect(rows(el)).toEqual(['5 Almalexia', '12 Vivec', '12 Scamp (Vivec)']);
    expect(el.querySelector('.status')!.textContent).toContain('Vivec moved to 2nd');
    // Nothing below its creature: it can't move down any more.
    expect(button(row('Vivec'), 'Move down').disabled).toBe(true);
    button(row('Scamp'), 'Move up').click();
    await settle();
    expect(rows(el)).toEqual(['5 Almalexia', '12 Scamp (Vivec)', '12 Vivec']);

    button([...el.querySelectorAll('app-order-panel li.row')].at(-1)!, 'Remove').click();
    await settle();
    expect(rows(el)).toEqual(['5 Almalexia']);
  });

  it('a creature a player took over: plain stat block, its Health, moved and removed', async () => {
    initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
    const fakes = TestBed.inject(CharacterBackend) as unknown as FakeSheetBackend;
    fakes.docs.set('char-bob', {
      ...fakes.docs.get('char-bob')!,
      effects: [
        {
          id: 'x',
          target: 'creature',
          kind: 'controlled',
          by: 'command',
          sourceKey: 'npc:guard:1:orc:female',
          name: 'Orc Guard',
          color: 'warrior',
          source: 'Command Humanoid',
          lost: 4,
          max: 40,
          temp: 0,
          duration: '6 rounds',
        },
      ],
    } as never);
    initiative.entries.set('char-bob', {
      id: 'char-bob',
      kind: 'character',
      characterId: 'char-bob',
      ownerId: 'bob',
      name: 'Vivec',
      value: 12,
      order: 1,
      dmSet: false,
      updatedAt: null,
    });
    initiative.entries.set('char-bob~x', {
      id: 'char-bob~x',
      kind: 'creature',
      characterId: 'char-bob',
      ownerId: 'bob',
      creature: 'Orc Guard',
      name: 'Orc Guard (Vivec)',
      bar: 90,
      color: 'warrior',
      value: 12,
      order: 2,
      updatedAt: null,
    });
    const { el, settle } = await render();
    const row = () =>
      [...el.querySelectorAll('app-order-panel li.row')].find((r) =>
        r.querySelector('.name')!.textContent!.includes('Orc Guard'),
      )!;
    row().querySelector<HTMLButtonElement>('.name-button')!.click();
    await settle();
    const dialog = document.querySelector('app-creature-stats')!;
    expect(dialog.textContent).toContain('Health 36 / 40');
    expect(dialog.textContent).toContain('Controlled · Command Humanoid');
    expect(dialog.querySelector('app-stat-block')!.textContent).toContain('Orc Guard (Vivec)');
    expect(dialog.querySelector('app-stat-block button')).toBeNull();
    button(dialog, 'Close').click();
    await settle();
    button(row(), 'Move up').click();
    await settle();
    expect(rows(el)).toEqual(['12 Orc Guard (Vivec)', '12 Vivec']);
    button(row(), 'Remove').click();
    await settle();
    expect(rows(el)).toEqual(['12 Vivec']);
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

  describe('prepared encounters', () => {
    const here = { campaignId: 'camp-1' };
    const enemy = (
      sourceKey: string,
      baseName: string,
      name: string | null = null,
      shown = false,
    ): PreparedEnemy => ({
      sourceKey,
      baseName,
      color: sourceKey.startsWith('creature:cliff-racer') ? 'beasts' : null,
      name,
      shown,
    });
    const ambush = (): WithIdPrepared => ({
      id: 'prep-a',
      name: 'Ambush at the Foyada',
      notes: 'They wait on the ridge.\nLoot: 40 gold.',
      enemies: [
        enemy('creature:cliff-racer', 'Cliff Racer', 'Racer Matriarch', true),
        enemy('creature:cliff-racer', 'Cliff Racer'),
        enemy('creature:cliff-racer', 'Cliff Racer'),
      ],
      createdAt: null,
      updatedAt: null,
    });
    type WithIdPrepared = PreparedEncounter & { id: string };
    const panel = (el: HTMLElement) => el.querySelector('app-prepared-panel')!;

    it("lists the campaign's prepared encounters with a summary, even with nothing running", async () => {
      prepared.put(here, ambush());
      const { el } = await render();
      expect(panel(el).textContent).toContain('Ambush at the Foyada');
      expect(panel(el).textContent).toContain('3 Cliff Racer');
      expect(panel(el).textContent).toContain('1 shown to players');
      // In the saved Bestiary colour, without creatures.json.
      expect(panel(el).querySelector('app-enemy-summary .bestiary-beasts')!.textContent).toBe(
        '3 Cliff Racer',
      );
    });

    it('Load with nothing running: starts, rolls the enemies in, shows its notes to the DM', async () => {
      prepared.put(here, ambush());
      const { el, settle } = await render();
      button(panel(el), 'Load').click();
      await settle();
      expect(confirm.choose).not.toHaveBeenCalled();
      expect(initiative.calls).toEqual(['startEncounter', 'addEnemies(3)']);
      const details = [...initiative.details.values()].map((d) => d.name);
      expect(details).toEqual(['Racer Matriarch', 'Cliff Racer 1', 'Cliff Racer 2']);
      // Shown as prepared: only the Matriarch has a public name.
      expect([...initiative.entries.values()].map((e) => e.kind === 'enemy' && e.name)).toEqual([
        'Racer Matriarch',
        null,
        null,
      ]);
      expect(initiative.loaded?.loaded).toEqual([
        { preparedId: 'prep-a', name: 'Ambush at the Foyada' },
      ]);
      expect(el.textContent).toContain('Loaded encounter (only you see this)');
      expect(el.querySelector('.notes')!.textContent).toContain('They wait on the ridge.');
      expect(el.querySelector('.status')!.textContent).toContain('Loaded Ambush at the Foyada');
      // The prepared encounter itself never changes.
      expect(prepared.calls).toEqual([]);
      expect(prepared.itemsOf(here)[0]).toEqual(ambush());
    });

    it('Load while one runs: Cancel does nothing', async () => {
      initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 0 };
      prepared.put(here, ambush());
      const { el, settle } = await render();
      confirm.choose.mockResolvedValueOnce(null);
      button(panel(el), 'Load').click();
      await settle();
      expect(confirm.choose).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Load Ambush at the Foyada?' }),
      );
      expect(initiative.calls).toEqual([]);
    });

    it('Load while one runs: Replace ends it (same cleanup as End) and starts the new one', async () => {
      initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 4 };
      initiative.entries.set('old', {
        id: 'old',
        kind: 'enemy',
        name: null,
        enemyNo: 4,
        value: 3,
        order: 1024,
        updatedAt: null,
      });
      prepared.put(here, ambush());
      const { el, settle } = await render();
      confirm.choose.mockResolvedValueOnce('replace');
      button(panel(el), 'Load').click();
      await settle();
      expect(initiative.calls).toEqual(['endEncounter', 'startEncounter', 'addEnemies(3)']);
      expect(initiative.entries.has('old')).toBe(false);
      // A fresh encounter: numbers start again at 1.
      expect([...initiative.entries.values()].map((e) => e.kind === 'enemy' && e.enemyNo)).toEqual([
        1, 2, 3,
      ]);
    });

    it('Load while one runs: Add brings reinforcements, numbers continue, names kept', async () => {
      initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 5 };
      initiative.entries.set('old', {
        id: 'old',
        kind: 'enemy',
        name: null,
        enemyNo: 2,
        value: 30,
        order: 1024,
        updatedAt: null,
      });
      initiative.details.set('old', {
        id: 'old',
        name: 'Cliff Racer',
        baseName: 'Cliff Racer',
        sourceKey: 'creature:cliff-racer',
        initiativeMod: 2,
        advantage: false,
        updatedAt: null,
      });
      initiative.loaded = {
        loaded: [{ preparedId: 'prep-x', name: 'Opening' }],
        rolls: [],
        updatedAt: null,
      };
      prepared.put(here, ambush());
      const { el, settle } = await render();
      confirm.choose.mockResolvedValueOnce('add');
      button(panel(el), 'Load').click();
      await settle();
      expect(initiative.calls).toEqual(['addEnemies(3)']);
      expect(initiative.details.get('old')!.name).toBe('Cliff Racer 1');
      const added = [...initiative.details.values()].filter((d) => d.id !== 'old');
      expect(added.map((d) => d.name)).toEqual([
        'Racer Matriarch',
        'Cliff Racer 2',
        'Cliff Racer 3',
      ]);
      const numbers = [...initiative.entries.values()]
        .filter((e) => e.id !== 'old')
        .map((e) => e.kind === 'enemy' && e.enemyNo);
      expect(numbers).toEqual([6, 7, 8]);
      expect(initiative.encounter!.lastEnemyNo).toBe(8);
      // Slotted by their numbers: the old 30 stays first.
      expect(rows(el)[0]).toContain('Cliff Racer 1');
      expect(initiative.loaded!.loaded.map((l) => l.name)).toEqual([
        'Opening',
        'Ambush at the Foyada',
      ]);
      // A loaded encounter deleted since: its name stays, its notes are gone.
      expect(el.textContent).toContain('Deleted from the campaign since');
    });

    it("refuses to load enemies that aren't in the Bestiary any more", async () => {
      prepared.put(here, { ...ambush(), enemies: [enemy('creature:gone', 'Old Thing')] });
      const { el, settle } = await render();
      button(panel(el), 'Load').click();
      await settle();
      expect(initiative.calls).toEqual([]);
      expect(el.querySelector('[role="alert"]')!.textContent).toContain(
        'Not in the Bestiary any more: Old Thing.',
      );
    });

    it('says when the encounter started but its enemies failed', async () => {
      prepared.put(here, ambush());
      const { el, settle } = await render();
      const add = initiative.addEnemies.bind(initiative);
      initiative.addEnemies = async () => {
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      };
      button(panel(el), 'Load').click();
      await settle();
      initiative.addEnemies = add;
      expect(el.querySelector('[role="alert"]')!.textContent).toContain(
        'started without its enemies',
      );
    });

    it('duplicates, saves to the library and deletes (after asking)', async () => {
      prepared.put(here, ambush());
      const { el, settle } = await render();
      button(panel(el), 'Duplicate').click();
      await settle();
      expect(
        prepared
          .itemsOf(here)
          .map((p) => p.name)
          .sort(),
      ).toEqual(['Ambush at the Foyada', 'Ambush at the Foyada (copy)']);
      const first = panel(el).querySelector('li')!;
      button(first, 'Save to library').click();
      await settle();
      expect(prepared.itemsOf({ uid: 'dm' }).map((p) => p.name)).toEqual(['Ambush at the Foyada']);
      confirm.ask.mockResolvedValueOnce(false);
      button(first, 'Delete').click();
      await settle();
      expect(prepared.itemsOf(here)).toHaveLength(2);
      button(panel(el).querySelector('li')!, 'Delete').click();
      await settle();
      expect(prepared.itemsOf(here)).toHaveLength(1);
      // The library copy is separate.
      expect(prepared.itemsOf({ uid: 'dm' })).toHaveLength(1);
    });

    it('From library… copies the picked one into the campaign', async () => {
      prepared.put({ uid: 'dm' }, { ...ambush(), id: 'lib-1', name: 'Library ambush' });
      pick.mockResolvedValueOnce('lib-1');
      const { el, settle } = await render();
      button(panel(el), 'From library').click();
      await settle();
      expect(pick).toHaveBeenCalledWith(
        expect.objectContaining({ items: [expect.objectContaining({ id: 'lib-1' })] }),
      );
      expect(prepared.itemsOf(here).map((p) => p.name)).toEqual(['Library ambush']);
      expect(prepared.itemsOf(here)[0].id).not.toBe('lib-1');
    });
  });

  describe('enemies in play (part 5)', () => {
    /** A Kagouti (Health 39, no defenses) in the order, hidden. */
    function kagouti(health = 39, id = 'e1', sourceKey = 'creature:kagouti', name = 'Kagouti') {
      initiative.encounter = { startedAt: null, updatedAt: null, lastEnemyNo: 1 };
      const state = health === 0 ? 'dead' : 'alive';
      initiative.entries.set(id, {
        id,
        kind: 'enemy',
        name: null,
        enemyNo: 1,
        value: 5,
        order: 1024,
        bar: Math.ceil((health * 100) / 39),
        state,
        conditions: [],
        color: null,
        updatedAt: null,
      });
      initiative.details.set(id, {
        id,
        name,
        baseName: name,
        sourceKey,
        initiativeMod: 1,
        advantage: false,
        health,
        maxHealth: 39,
        state,
        conditions: [],
        updatedAt: null,
      });
    }
    const details = (id = 'e1') => initiative.details.get(id)!;
    const entry = (id = 'e1') => initiative.entries.get(id) as unknown as Record<string, unknown>;

    async function openHealth() {
      const r = await render();
      await r.settle();
      button(r.el.querySelector('app-order-panel')!, 'Damage / Heal').click();
      await r.settle();
      const form = r.el.querySelector('app-enemy-health-form')!;
      const hit = async (amount: string, label = 'Damage') => {
        type(form.querySelector('input[type="number"]')!, amount);
        button(form, label).click();
        await r.settle();
      };
      return { ...r, form, hit };
    }

    it('shows the exact Health to the DM and only a bar to players', async () => {
      kagouti(25);
      const { el, settle } = await render();
      await settle();
      const row = el.querySelector('app-order-panel li.row')!;
      expect(row.textContent).toContain('25 / 39 · Hurt');
      expect(entry()).not.toHaveProperty('health');
      expect(entry()['bar']).toBe(65);
    });

    it('two damage writes from a stale screen add up (read in the transaction)', async () => {
      kagouti();
      const { el, hit } = await openHealth();
      await hit('10');
      expect(details().health).toBe(29);
      expect(entry()['bar']).toBe(75);
      // Another DM tab deals 10 more; this screen hasn't heard about it yet.
      initiative.details.set('e1', { ...details(), health: 19 });
      initiative.entries.set('e1', { ...initiative.entries.get('e1')!, bar: 49 } as never);
      await hit('10');
      expect(details().health).toBe(9);
      expect(entry()['bar']).toBe(24);
      expect(el.querySelector('app-order-panel li.row')!.textContent).toContain('9 / 39');
      expect(initiative.calls.filter((c) => c.startsWith('changeEnemy'))).toHaveLength(2);
    });

    it('refuses when the fresh Health would reach 0 without the DM having been asked', async () => {
      kagouti();
      const { el, hit } = await openHealth();
      initiative.details.set('e1', { ...details(), health: 5 });
      await hit('10');
      expect(confirm.choose).not.toHaveBeenCalled();
      expect(details().health).toBe(5);
      expect(el.textContent).toContain("Kagouti's Health changed meanwhile");
    });

    it('asks at 0 Health: kept as dead, healing clears the mark; Cancel deals nothing', async () => {
      kagouti(8);
      const { hit } = await openHealth();
      confirm.choose.mockResolvedValueOnce(null);
      await hit('20');
      expect(details().health).toBe(8);
      confirm.choose.mockResolvedValueOnce('dead');
      await hit('20');
      expect(confirm.choose).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Kagouti drops to 0 Health' }),
      );
      expect(details()).toMatchObject({ health: 0, state: 'dead' });
      expect(entry()).toMatchObject({ bar: 0, state: 'dead' });
      await hit('4', 'Heal');
      expect(details()).toMatchObject({ health: 4, state: 'alive' });
      expect(entry()).toMatchObject({ bar: 11, state: 'alive' });
    });

    it('removes the enemy at 0 when the DM picks Remove', async () => {
      kagouti(8);
      const { el, hit } = await openHealth();
      confirm.choose.mockResolvedValueOnce('remove');
      await hit('8');
      expect(initiative.details.has('e1')).toBe(false);
      expect(initiative.entries.has('e1')).toBe(false);
      expect(el.querySelectorAll('app-order-panel li.row')).toHaveLength(0);
    });

    it("gives a dead enemy's loot: opens its Bestiary line for the party", async () => {
      kagouti(0);
      const open = vi.spyOn(TestBed.inject(LootDialogService), 'open').mockImplementation(() => {});
      const { el, settle } = await render();
      await settle();
      const loot = creaturesJson.creatures.find((c) => c.id === 'kagouti')!.drops;
      const expected = {
        campaignId: 'camp-1',
        enemy: 'Kagouti',
        loot,
        party: expect.arrayContaining([
          expect.objectContaining({ playerId: 'bob', characterId: 'char-bob', name: 'Vivec' }),
        ]),
      };
      button(el.querySelector('app-order-panel')!, 'Give loot').click();
      await settle();
      expect(open).toHaveBeenLastCalledWith(expected);
      // The same from its stat block.
      button(el.querySelector('app-order-panel')!, 'Kagouti').click();
      await settle();
      const panel = document.querySelector('app-enemy-dialog')!;
      button(panel, 'Give loot').click();
      await settle();
      expect(open).toHaveBeenCalledTimes(2);
      button(panel, 'Close').click();
      await settle();
    });

    it('refuses a condition the enemy is immune to, with the reason', async () => {
      kagouti(20, 'e1', 'creature:skeletal-minion', 'Skeletal Minion');
      const { el, settle } = await render();
      await settle();
      button(el.querySelector('app-order-panel')!, 'Conditions').click();
      await settle();
      const form = el.querySelector('app-enemy-conditions')!;
      const select = form.querySelector('select')!;
      select.value = 'paralyzed';
      select.dispatchEvent(new Event('change'));
      button(form, 'Add').click();
      await settle();
      expect(form.textContent).toContain('immune to paralysis');
      expect(details().conditions).toEqual([]);
      select.value = 'prone';
      select.dispatchEvent(new Event('change'));
      button(form, 'Add').click();
      await settle();
      expect(details().conditions).toEqual([{ id: 'prone', source: null, duration: null }]);
      // Hidden: players get no conditions.
      expect(entry()['conditions']).toEqual([]);
    });

    it("rolls a stat block's attack and keeps it in the DM's recent rolls", async () => {
      kagouti();
      const { el, settle } = await render();
      await settle();
      button(el.querySelector('app-order-panel')!, 'Kagouti').click();
      await settle();
      const panel = document.querySelector('app-enemy-dialog')!;
      expect(panel.querySelector('#stat-block-title')!.textContent).toContain('Kagouti');
      button(panel, 'Roll to hit').click();
      await settle();
      expect(panel.querySelector('.r-headline')!.textContent).toMatch(/\d+/);
      expect(initiative.calls.some((c) => c.startsWith('addRoll('))).toBe(true);
      expect(el.querySelector('app-recent-rolls')!.textContent).toContain('Kagouti');
      button(panel, 'Close').click();
      await settle();
    });

    describe('magicka and fatigue', () => {
      const scamp = () => kagouti(28, 'e1', 'creature:scamp', 'Scamp'); // 20 magicka, 12 fatigue
      async function openPanel() {
        const r = await render();
        await r.settle();
        const row = () => r.el.querySelector('app-order-panel li.row')!;
        r.el.querySelector<HTMLButtonElement>('app-order-panel .name-button')!.click();
        await r.settle();
        const panel = document.querySelector('app-enemy-dialog')!;
        const form = () => panel.querySelector('app-pools-form')!;
        const spend = async (pool: string, amount: string, label = 'Spend') => {
          type(form().querySelector(`input[id$="-${pool}"]`)!, amount);
          [...form().querySelectorAll('button')]
            .find((b) => b.textContent!.trim().startsWith(label) && b.textContent!.includes(pool))!
            .click();
          await r.settle();
        };
        const result = () => form().querySelector('.result')!.textContent!.trim();
        return { ...r, row, panel, form, spend, result };
      }
      afterEach(() => document.querySelector('.cdk-overlay-container')?.remove());

      it('spends, refuses, restores and regains; the row has one line and no form', async () => {
        scamp();
        const { row, form, spend, result, settle } = await openPanel();
        expect(row().textContent).toContain('Magicka 20 / 20 · Fatigue 12 / 12 · Fresh');
        expect(row().querySelector('app-pools-form')).toBeNull();
        await spend('fatigue', '10');
        expect(details().fatigueSpent).toBe(10);
        expect(result()).toBe('10 fatigue spent (12 → 2).');
        expect(form().textContent).toContain('Fatigue 2 / 12 · Weary');
        expect(form().textContent).toContain('Fatigue -2 on d20 rolls');
        expect(form().textContent).toContain('blocks are unavailable');
        await spend('fatigue', '4');
        expect(result()).toBe('Only 2 fatigue left: nothing was spent');
        expect(details().fatigueSpent).toBe(10);
        await spend('fatigue', '', 'Restore');
        expect(result()).toBe('Enter a whole number from 1 to 10000.');
        button(form(), 'Regain 1').click();
        await settle();
        expect(details().fatigueSpent).toBe(9);
      });

      it('collapses a hidden enemy: the mark is public, the numbers are not; rolls are refused', async () => {
        scamp();
        const { row, panel, spend, settle } = await openPanel();
        await spend('fatigue', '12');
        expect(row().querySelector('.mark')!.textContent).toBe('Collapsed');
        expect(entry()).toMatchObject({ collapsed: true, name: null, color: null, conditions: [] });
        for (const key of ['magickaSpent', 'fatigueSpent', 'band']) {
          expect(entry()).not.toHaveProperty(key);
        }
        button(panel, 'Roll to hit').click();
        await settle();
        expect(panel.querySelector('.r-headline')!.textContent).toBe("Collapsed: it can't act");
        await spend('fatigue', '1', 'Restore');
        expect(entry()['collapsed']).toBe(false);
        expect(row().querySelector('.mark')).toBeNull();
      });

      it('a cost button pays once per press and rolling never does', async () => {
        scamp();
        const { panel, result, settle } = await openPanel();
        const cost = () => button(panel.querySelector('app-stat-block')!, 'Spend 7 magicka');
        button(panel, 'Roll to hit').click();
        await settle();
        expect(details().magickaSpent).toBeUndefined();
        cost().click();
        await settle();
        expect(result()).toBe('Fireball: 7 magicka paid (20 → 13).');
        expect(panel.querySelector('app-stat-block .paid')!.textContent).toBe(result());
        cost().click();
        await settle();
        expect(details().magickaSpent).toBe(14);
        // 6 left: refused, and the button says why.
        expect(cost().getAttribute('aria-disabled')).toBe('true');
        expect(cost().textContent).toContain('Not enough magicka for Fireball (needs 7, 6 left)');
        cost().click();
        await settle();
        expect(details().magickaSpent).toBe(14);
        expect(result()).toContain('Nothing was paid');
      });

      it('a silent listener: the result and the new values show at once, and the next press pays from them', async () => {
        scamp();
        const { row, panel, form, spend, result, settle } = await openPanel();
        await spend('fatigue', '5');
        initiative.silent = true;
        const cost = () => button(panel.querySelector('app-stat-block')!, 'Spend 7 magicka');
        cost().click();
        await settle();
        expect(result()).toBe('Fireball: 7 magicka paid (20 → 13).');
        expect(form().textContent).toContain('Magicka 13 / 20');
        // The fatigue spent before stays spent.
        expect(form().textContent).toContain('Fatigue 7 / 12 · Steady');
        expect(row().textContent).toContain('Magicka 13 / 20');
        cost().click();
        await settle();
        expect(result()).toBe('Fireball: 7 magicka paid (13 → 6).');
        expect(form().textContent).toContain('Magicka 6 / 20');
        expect(cost().getAttribute('aria-disabled')).toBe('true');

        // Another tab restores everything; the listener wakes up and is in charge again.
        const at = new Date(details().updatedAt!.getTime() + 1);
        initiative.details.set('e1', { ...details(), magickaSpent: 0, updatedAt: at });
        initiative.catchUp();
        await settle();
        expect(form().textContent).toContain('Magicka 20 / 20');
      });

      it('two quick presses write once; a slow write keeps the buttons disabled past 15 s', async () => {
        scamp();
        const { fixture, panel, form, result, settle } = await openPanel();
        initiative.silent = true;
        let answer!: () => void;
        initiative.slow = new Promise<void>((resolve) => (answer = resolve));
        const cost = () => button(panel.querySelector('app-stat-block')!, 'Spend 7 magicka');
        const settleSlow = async () => {
          for (let i = 0; i < 6; i++) await Promise.resolve();
          fixture.detectChanges();
          TestBed.tick();
        };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
          cost().click();
          cost().click();
          await settleSlow();
          expect(cost().disabled).toBe(true);
          expect(button(form(), 'Spend').disabled).toBe(true);
          await vi.advanceTimersByTimeAsync(16_000);
          await settleSlow();
          expect(result()).toContain('Still saving');
          expect(cost().disabled).toBe(true);
          expect(button(form(), 'Regain').disabled).toBe(true);
          cost().click();
        } finally {
          vi.useRealTimers();
        }
        answer();
        await settleSlow();
        await settle();
        expect(initiative.calls.filter((c) => c.startsWith('changeEnemy'))).toHaveLength(1);
        expect(result()).toBe('Fireball: 7 magicka paid (20 → 13).');
        expect(cost().disabled).toBe(false);
      });

      it('says when the write failed, and the buttons are back', async () => {
        scamp();
        const { form, spend, result } = await openPanel();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        initiative.failNext = new Error('refused');
        await spend('magicka', '5');
        expect(result()).toContain('Nothing was changed:');
        expect(details().magickaSpent).toBeUndefined();
        expect(button(form(), 'Spend').disabled).toBe(false);
      });

      it('a guard with a race: Block for 1 fatigue, refused while Weary', async () => {
        kagouti(48, 'e1', 'npc:guard:0:orc:female', 'Orc Guard');
        const { panel, spend, form, result, settle } = await openPanel();
        const block = () =>
          [...panel.querySelectorAll('app-stat-block .entry')].find((e) =>
            e.textContent!.trim().startsWith('Block.'),
          )!;
        button(block(), 'Spend 1 fatigue').click();
        await settle();
        expect(details().fatigueSpent).toBe(1);
        const max = Number(/Fatigue \d+ \/ (\d+)/.exec(form().textContent!)![1]);
        await spend('fatigue', String(max - 3));
        button(block(), 'Spend 1 fatigue').click();
        await settle();
        expect(result()).toContain('Weary: power attacks');
        expect(details().fatigueSpent).toBe(max - 2);
      });

      it('Conditioned: Block is free, without a button', async () => {
        kagouti(88, 'e1', 'npc:guard:1', 'Guard');
        const { panel } = await openPanel();
        const text = panel.querySelector('app-stat-block')!.textContent!;
        expect(text).toContain('Free (Conditioned)');
        expect(button(panel.querySelector('app-stat-block')!, 'Spend 1 fatigue')).toBeUndefined();
      });
    });
  });
});
