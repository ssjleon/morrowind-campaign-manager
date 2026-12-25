import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import classesJson from '../../../public/data/classes.json';
import creaturesJson from '../../../public/data/creatures.json';
import racesJson from '../../../public/data/races.json';
import skillsJson from '../../../public/data/skills.json';
import { PreparedEncounterData } from '../models';
import { RulesDataService } from '../services/rules-data.service';
import { ConfirmService } from '../shared/confirm-dialog/confirm-dialog';
import { PreparedDialogService } from './prepared-dialog';

const files: Record<string, unknown> = {
  creatures: creaturesJson,
  races: racesJson,
  classes: classesJson,
  skills: skillsJson,
};

describe('PreparedDialog (the prepared encounter editor)', () => {
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let saved: PreparedEncounterData[];
  let answer: string | null;

  beforeEach(() => {
    confirm = { ask: vi.fn(async () => true) };
    saved = [];
    answer = null;
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfirmService, useValue: confirm },
        { provide: RulesDataService, useValue: { load: (f: string) => of(files[f]) } },
      ],
    });
  });

  afterEach(() => {
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }

  function open(initial: PreparedEncounterData | null = null) {
    const result = TestBed.inject(PreparedDialogService).edit({
      initial,
      save: async (data) => {
        saved.push(data);
        return answer;
      },
    });
    return result;
  }

  const root = () => document.querySelector('app-prepared-dialog') as HTMLElement;
  const button = (text: string) =>
    [...root().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent!.trim().startsWith(text),
    )!;
  const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string, event = 'input') => {
    input.value = value;
    input.dispatchEvent(new Event(event));
    TestBed.tick();
  };

  it('builds an encounter: name, notes, enemies with a count, custom name and shown', async () => {
    const result = open();
    await settle();
    expect(root().querySelector('h2')!.textContent).toContain('New prepared encounter');
    type(root().querySelector<HTMLInputElement>('#prepared-name')!, '  Ambush at the Foyada ');
    type(root().querySelector('textarea')!, 'On the ridge');
    type(root().querySelector<HTMLInputElement>('input[type="search"]')!, 'bandit');
    await settle();
    const bandit = [...root().querySelectorAll<HTMLButtonElement>('.pick')].find((b) =>
      b.textContent!.includes('Bandit'),
    )!;
    const banditName = bandit.querySelector('.name')!.textContent!.trim();
    bandit.click();
    TestBed.tick();
    type(root().querySelector<HTMLInputElement>('.row input[type="number"]')!, '3', 'change');
    const names = root().querySelectorAll<HTMLInputElement>('.enemies .name input');
    expect([...names].map((n) => n.placeholder)).toEqual([
      `${banditName} 1`,
      `${banditName} 2`,
      `${banditName} 3`,
    ]);
    type(names[0], 'Bandit Leader');
    expect(
      [...root().querySelectorAll<HTMLInputElement>('.enemies .name input')].map(
        (n) => n.placeholder,
      ),
    ).toEqual(['Bandit Leader', `${banditName} 1`, `${banditName} 2`]);
    root().querySelector<HTMLInputElement>('.enemies .shown input')!.click();
    TestBed.tick();
    button('Save').click();
    await settle();
    expect(saved).toEqual([
      {
        name: 'Ambush at the Foyada',
        notes: 'On the ridge',
        enemies: [
          expect.objectContaining({
            name: 'Bandit Leader',
            shown: true,
            baseName: banditName,
            color: 'thief',
          }),
          expect.objectContaining({ name: null, shown: false }),
          expect.objectContaining({ name: null, shown: false }),
        ],
      },
    ]);
    expect(await result).toBe(true);
    expect(root()).toBeNull();
  });

  it('fills in the colours of an older encounter when it is saved again', async () => {
    void open({
      name: 'Old one',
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
    });
    await settle();
    button('Save').click();
    await settle();
    expect(saved[0].enemies[0].color).toBe('beasts');
  });

  it("doesn't save without a name, and says why after Save", async () => {
    void open();
    await settle();
    expect(root().querySelector('.problems')).toBeNull();
    button('Save').click();
    await settle();
    expect(saved).toEqual([]);
    expect(root().querySelector('.problems')!.textContent).toContain('Give the encounter a name.');
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
  });

  it('stays open and shows why when saving fails', async () => {
    answer = "Saving the encounter didn't work: offline.";
    void open({ name: 'Ambush', notes: '', enemies: [] });
    await settle();
    button('Save').click();
    await settle();
    expect(root().textContent).toContain("Saving the encounter didn't work");
  });

  it('cancels at once when nothing changed; asks first when something did', async () => {
    let result = open({ name: 'Ambush', notes: '', enemies: [] });
    await settle();
    button('Cancel').click();
    await settle();
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(await result).toBe(false);

    result = open({ name: 'Ambush', notes: '', enemies: [] });
    await settle();
    type(root().querySelector<HTMLInputElement>('#prepared-name')!, 'Ambush 2');
    confirm.ask.mockResolvedValueOnce(false);
    button('Cancel').click();
    await settle();
    expect(confirm.ask).toHaveBeenCalledTimes(1);
    expect(root()).not.toBeNull();
    button('Cancel').click();
    await settle();
    expect(await result).toBe(false);
    expect(saved).toEqual([]);
  });

  const choose = (select: HTMLSelectElement, value: string) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
    TestBed.tick();
  };
  const guard = { sourceKey: 'npc:guard:1', baseName: 'Guard', color: 'warrior' as const };

  it("chooses a template row's race and sex; custom names and Shown stay", async () => {
    open({
      name: 'Gate',
      notes: '',
      enemies: [
        { ...guard, name: 'Captain Bol', shown: true },
        { ...guard, name: null, shown: false },
        { sourceKey: 'creature:rat', baseName: 'Rat', color: 'beasts', name: null, shown: false },
      ],
    });
    await settle();
    // Only the template's row has the select, on "Any race".
    expect(root().querySelectorAll('.row select.race')).toHaveLength(1);
    const race = () => root().querySelector<HTMLSelectElement>('.row select.race')!;
    expect(race().value).toBe('');
    expect(race().options).toHaveLength(11);
    expect(race().closest('label')!.textContent).toContain('Race of Guard');
    expect(root().querySelector('.row select.sex')).toBeNull();
    race().focus();
    choose(race(), 'orc');
    // The row is kept, so the focus is too.
    expect(document.activeElement).toBe(race());
    choose(root().querySelector<HTMLSelectElement>('.row select.sex')!, 'female');
    expect(root().querySelector('.row legend')!.textContent).toBe('Orc Guard');
    button('Save').click();
    await settle();
    const orc = { sourceKey: 'npc:guard:1:orc:female', baseName: 'Orc Guard', color: 'warrior' };
    expect(saved[0].enemies.slice(0, 2)).toEqual([
      { ...orc, name: 'Captain Bol', shown: true },
      { ...orc, name: null, shown: false },
    ]);
  });

  it('refuses more than 20 of the same race and sex over two rows', async () => {
    const many = (sourceKey: string, n: number) =>
      Array.from({ length: n }, () => ({ ...guard, sourceKey, name: null, shown: false }));
    open({
      name: 'Gate',
      notes: '',
      enemies: [...many('npc:guard:1:orc:male', 15), ...many('npc:guard:1:orc:female', 15)].map(
        (e) => ({ ...e, baseName: 'Orc Guard' }),
      ),
    });
    await settle();
    choose(root().querySelectorAll<HTMLSelectElement>('.row select.sex')[1], 'male');
    button('Save').click();
    await settle();
    expect(saved).toEqual([]);
    expect(root().textContent).toContain('at most 20 of the same race and sex (now 30)');
  });

  it("shows a template's block with a race from the search, without changing the pick", async () => {
    open();
    await settle();
    type(root().querySelector<HTMLInputElement>('input[type="search"]')!, 'captain of the guard');
    await settle();
    root().querySelector<HTMLButtonElement>('.results .block')!.click();
    await settle();
    const dialog = document.querySelector('app-stat-block-dialog')!;
    expect(dialog.textContent).toContain('any race');
    choose(dialog.querySelector<HTMLSelectElement>('select.race')!, 'high-elf');
    expect(dialog.querySelector('h2')!.textContent).toBe('High Elf Captain of the guard');
    choose(dialog.querySelector<HTMLSelectElement>('select.race')!, '');
    expect(dialog.querySelector('h2')!.textContent).toBe('Captain of the guard');
    expect(root().querySelectorAll('.row')).toHaveLength(0);
  });
});
