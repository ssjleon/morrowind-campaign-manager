import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CharacterInitiativeEntry, EnemyInitiativeEntry, WithId } from '../../models';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { testCharacter } from './logic/testing';
import { FakeCombatLog, FakeInitiative, sheetProviders } from './sheet-testing';

/** The sheet in a campaign with an encounter running (campaigns part 3). */
describe('CharacterSheetPage: the initiative order', () => {
  let initiative: FakeInitiative;
  let log: FakeCombatLog;

  const enemy = (
    id: string,
    value: number,
    order: number,
    enemyNo: number,
    name: string | null = null,
  ) =>
    ({
      id,
      kind: 'enemy',
      name,
      enemyNo,
      value,
      order,
      updatedAt: null,
    }) as WithId<EnemyInitiativeEntry>;
  const mine = (value: number, order: number, dmSet = false) =>
    ({
      id: 'char-1',
      kind: 'character',
      characterId: 'char-1',
      ownerId: 'alice',
      name: 'Nerevar',
      value,
      order,
      dmSet,
      updatedAt: null,
    }) as WithId<CharacterInitiativeEntry>;

  async function render(active = true, campaignId: string | null = 'camp-1') {
    localStorage.clear();
    const fakes = sheetProviders();
    initiative = fakes.initiative;
    log = fakes.log;
    fakes.backend.docs.set('char-1', testCharacter({ name: 'Nerevar' }, { campaignId }));
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        // Every d20 shows 14.
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
    initiative.active.set(active);
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const buttonIn = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text));
  const popover = () => document.querySelector('app-roll-results')!;

  async function rollInitiative(fixture: { whenStable(): Promise<unknown> }, el: HTMLElement) {
    el.querySelector<HTMLButtonElement>(
      'app-sheet-header .initiative app-roll-button button',
    )!.click();
    await fixture.whenStable();
  }

  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((e) => e.remove()));

  it('offers Add to initiative after the roll and adds the character', async () => {
    const { fixture, el } = await render();
    initiative.list.set([enemy('e1', 18, 1024, 1), enemy('e2', 9, 2048, 2)]);
    await rollInitiative(fixture, el);
    const add = buttonIn(popover(), 'Add to initiative')!;
    expect(add).toBeDefined();
    const value = Number(/\((-?\d+)\)/.exec(add.textContent!)![1]);
    add.click();
    await fixture.whenStable();
    expect(initiative.writes).toEqual([{ op: 'add', id: 'char-1', value }]);
    expect(popover().textContent).toContain(`Added to the initiative order (${value})`);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'initiative',
        text: `Added to the initiative order (${value})`,
      }),
    );
    // Placed by its number: between the 18 and the 9.
    expect(initiative.list().map((e) => e.id)).toEqual(['e1', 'char-1', 'e2']);
  });

  it('asks before replacing a number already in the order', async () => {
    const { fixture, el } = await render();
    initiative.list.set([mine(3, 1024)]);
    await rollInitiative(fixture, el);
    buttonIn(popover(), 'Add to initiative')!.click();
    await fixture.whenStable();
    expect(popover().textContent).toContain("You're already in the order at 3.");
    expect(initiative.writes).toEqual([]);
    const replace = buttonIn(popover(), 'Replace 3 with')!;
    replace.click();
    await fixture.whenStable();
    expect(initiative.writes.length).toBe(1);
    expect(popover().textContent).toContain('Replaced initiative 3 with');
  });

  it('refuses when the DM has set the number', async () => {
    const { fixture, el } = await render();
    initiative.list.set([mine(17, 1024, true)]);
    await rollInitiative(fixture, el);
    buttonIn(popover(), 'Add to initiative')!.click();
    await fixture.whenStable();
    expect(popover().textContent).toContain('The DM has set your initiative (17)');
    expect(buttonIn(popover(), 'Replace')).toBeUndefined();
    expect(initiative.writes).toEqual([]);
  });

  it('only logs the roll when no encounter is running', async () => {
    const { fixture, el } = await render(false);
    await rollInitiative(fixture, el);
    expect(buttonIn(popover(), 'Add to initiative')).toBeUndefined();
    expect(popover().textContent).toContain('No encounter is running');
    expect(log.append).toHaveBeenCalledWith(expect.objectContaining({ kind: 'initiative' }));
  });

  it('outside a campaign says to join one', async () => {
    const { fixture, el } = await render(false, null);
    await rollInitiative(fixture, el);
    expect(popover().textContent).toContain('Join a campaign to use the initiative order');
  });

  it('shows the order in the drawer: hidden enemies as "Enemy N", revealed ones by name', async () => {
    const { fixture, el } = await render();
    initiative.list.set([
      enemy('e1', 18, 1024, 1),
      mine(14, 2048),
      enemy('e2', 9, 3072, 2, 'Cliff Racer 2'),
    ]);
    buttonIn(el.querySelector('app-sheet-header .session')!, 'Initiative')!.click();
    await fixture.whenStable();
    const drawer = el.querySelector('#drawer-initiative')!;
    const rows = [...drawer.querySelectorAll('li')].map((li) =>
      li.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual(['18 Enemy 1', '14 Nerevar (you)', '9 Cliff Racer 2']);
    expect(drawer.textContent).not.toContain('round');
    expect(buttonIn(drawer, 'Leave the initiative order')).toBeDefined();
  });

  it("shows every enemy's Health bar without numbers; colour and conditions only when revealed", async () => {
    const { fixture, el } = await render();
    const stunned = [{ id: 'stunned' as const, source: null, duration: '1 round' }];
    initiative.list.set([
      // Hidden: the rules keep its colour null and its conditions empty.
      { ...enemy('e1', 18, 1024, 1), bar: 40, state: 'alive', conditions: [], color: null },
      {
        ...enemy('e2', 9, 2048, 2, 'Kagouti'),
        bar: 0,
        state: 'dead',
        conditions: stunned,
        color: 'beasts',
      },
      { ...enemy('e3', 5, 3072, 3, 'Old Rat') },
    ]);
    buttonIn(el.querySelector('app-sheet-header .session')!, 'Initiative')!.click();
    await fixture.whenStable();
    const drawer = el.querySelector('#drawer-initiative')!;
    const [hidden, dead, older] = [...drawer.querySelectorAll('li')];
    const bar = (li: Element) => li.querySelector('app-enemy-bar [role="img"]')!;
    expect(bar(hidden).getAttribute('aria-label')).toBe('Health: Badly hurt');
    expect(hidden.querySelector('[class*="bestiary-"]')).toBeNull();
    expect(hidden.textContent).not.toMatch(/\d+ \/ \d+/);
    expect(hidden.querySelector('.conds')).toBeNull();
    expect(bar(dead).getAttribute('aria-label')).toBe('Health: Dead');
    expect(dead.textContent).toContain('Dead');
    expect(dead.querySelector('.bestiary-beasts')!.textContent).toContain('Kagouti');
    expect(dead.querySelector('.conds')!.textContent).toContain('Stunned (1 round)');
    // Entries from before Health existed: full and alive.
    expect(bar(older).getAttribute('aria-label')).toBe('Health: Unhurt');
    expect(drawer.textContent).not.toMatch(/\d+ \/ \d+/);
  });

  it('marks Collapsed, also for hidden enemies and creatures; Dead wins', async () => {
    const { fixture, el } = await render();
    initiative.list.set([
      { ...enemy('e1', 18, 1024, 1), bar: 100, state: 'alive', conditions: [], collapsed: true },
      { ...enemy('e2', 9, 2048, 2, 'Rat'), bar: 0, state: 'dead', conditions: [], collapsed: true },
      {
        id: 'x~c',
        kind: 'creature',
        characterId: 'x',
        ownerId: 'x',
        creature: 'Scamp',
        name: 'Scamp (Ann)',
        bar: 50,
        collapsed: true,
        color: 'daedra',
        value: 3,
        order: 3072,
        updatedAt: null,
      },
    ]);
    buttonIn(el.querySelector('app-sheet-header .session')!, 'Initiative')!.click();
    await fixture.whenStable();
    const rows = [...el.querySelectorAll('#drawer-initiative li')];
    expect(rows.map((r) => r.querySelector('.mark')!.textContent)).toEqual([
      'Collapsed',
      'Dead',
      'Collapsed',
    ]);
    const label = (r: Element) => r.querySelector('[role="img"]')!.getAttribute('aria-label');
    expect(label(rows[0])).toBe('Health: Unhurt, collapsed');
    expect(label(rows[1])).toBe('Health: Dead');
  });

  it('hides Leave once the DM has set the number', async () => {
    const { fixture, el } = await render();
    initiative.list.set([mine(14, 1024, true)]);
    buttonIn(el.querySelector('app-sheet-header .session')!, 'Initiative')!.click();
    await fixture.whenStable();
    const drawer = el.querySelector('#drawer-initiative')!;
    expect(drawer.textContent).toContain('(you, set by the DM)');
    expect(drawer.textContent).toContain('The DM has set your initiative.');
    expect(buttonIn(drawer, 'Leave')).toBeUndefined();
  });
});
