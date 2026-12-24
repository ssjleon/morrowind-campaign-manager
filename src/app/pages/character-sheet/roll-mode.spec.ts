import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Character, InventoryItem, WithId } from '../../models';
import { dice } from '../../rules/testing';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { FeatureRunner } from './feature-runner';
import { InventoryActions } from './inventory-actions';
import { inventoryRows } from './logic/items';
import { historyTo, item, testBarbarian, testCharacter } from './logic/testing';
import { BrewDialogService } from './parts/brew-dialog';
import { RechargeDialogService } from './parts/recharge-dialog';
import { RollModeDialogService } from './parts/roll-mode-dialog';
import { FakeCombatLog, FakeRollMode, FakeSheetBackend, sheetProviders } from './sheet-testing';
import { SheetStore } from './sheet-store';

/**
 * Advantage and disadvantage on the page: both dice, one journal line, every cost paid once,
 * and nothing paid when the choice is cancelled.
 */
describe('rolling with advantage or disadvantage', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let rollMode: FakeRollMode;

  async function render(options: {
    character?: WithId<Character>;
    items?: WithId<InventoryItem>[];
    rolls: [number, number][];
    /** Use the real dialog instead of the fake answer. */
    realDialog?: boolean;
  }) {
    localStorage.clear();
    const fakes = sheetProviders();
    ({ backend, log, rollMode } = fakes);
    backend.docs.set('char-1', options.character ?? testCharacter({ name: 'Manami' }));
    backend.items = options.items ?? [];
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers.filter(
          (p) =>
            !options.realDialog || (p as { provide?: unknown }).provide !== RollModeDialogService,
        ),
        { provide: DICE_RANDOM, useValue: dice(...options.rolls) },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const get = <T>(type: Type<T>): T => fixture.debugElement.injector.get(type);
    const store = get(SheetStore);
    return { fixture, el, get, store, row: rowOf(store) };
  }

  const rowOf = (store: SheetStore) => (name: string) =>
    inventoryRows(store.items(), store.catalog()).find((r) => r.name.includes(name))!;
  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;
  const rollLines = () => log.entries().filter((e) => e.kind === 'roll');
  /** The d20 itself once, then how it turned out: both are rolls for the DM's "Rolls only". */
  const expectOneCheck = () => {
    expect(rollLines().filter((e) => / check/.test(e.text))).toHaveLength(1);
    expect(rollLines()).toHaveLength(2);
  };
  const condition = (id: 'prone' | 'invisible') => [{ id, source: null, duration: null }];
  /** A Warrior's sheet with a longsword in hand. */
  const warrior = (level = 1, overrides: Partial<Character> = {}) =>
    testCharacter(
      { name: 'Manami', raceId: 'nord', classId: 'warrior', fightingStyle: 'Sword and Board' },
      { level, levelHistory: historyTo(level, { 3: { subclassId: 'knight' } }), ...overrides },
    );
  const sword = () => item('iron-longsword', { equipped: true });

  it('rolls an attack with both dice, dims the dropped one and writes one journal line', async () => {
    const { fixture, el } = await render({
      character: warrior(1, { conditions: condition('invisible') }),
      items: [sword()],
      rolls: [
        [17, 20],
        [6, 20],
      ],
    });
    el.querySelector<HTMLButtonElement>('app-attacks-panel app-roll-button button')!.click();
    await fixture.whenStable();
    expect(rollMode.ask).toHaveBeenCalledTimes(1);
    const shown = document.querySelector('app-roll-results')!;
    expect(shown.querySelector('.two-dice')!.textContent).toContain('Advantage (Invisible)');
    const chips = [...shown.querySelectorAll('.two-dice .die')];
    expect(chips.map((c) => c.classList.contains('dropped'))).toEqual([false, true]);
    expect(rollLines()).toHaveLength(1);
    expect(rollLines()[0].text).toMatch(
      /^Iron Longsword attack with advantage \(Invisible\): 17 \/ 6 → 17 \+ \d+ = \d+$/,
    );
  });

  it('a power attack pays its fatigue once with disadvantage, and nothing when cancelled', async () => {
    const { fixture, el, store } = await render({
      character: warrior(1, { conditions: condition('prone') }),
      items: [sword()],
      rolls: [
        [17, 20],
        [6, 20],
      ],
    });
    const before = store.view()!.pools.fatigue.current;
    const cost = store.view()!.attacks[0].powerAttack.cost;
    rollMode.ask.mockResolvedValueOnce(null);
    button(el.querySelector('app-attacks-panel')!, 'Power').click();
    await fixture.whenStable();
    expect(store.view()!.pools.fatigue.current).toBe(before);
    expect(log.entries()).toHaveLength(0);
    expect(document.querySelector('app-roll-results')).toBeNull();

    button(el.querySelector('app-attacks-panel')!, 'Power').click();
    await fixture.whenStable();
    expect(store.view()!.pools.fatigue.current).toBe(before - cost);
    expect(rollLines()).toHaveLength(1);
    expect(rollLines()[0].text).toContain('with disadvantage (Prone): 17 / 6 → 6');
  });

  it('a spell spends its magicka once; cancelling the hit roll keeps it on offer', async () => {
    const base = testCharacter({ name: 'Manami' });
    const { fixture, el, store } = await render({
      character: base,
      rolls: [
        [17, 20],
        [6, 20],
      ],
    });
    const spell = store.view()!.spells.find((s) => s.hitParts)!;
    const before = store.view()!.pools.magicka.current;
    const li = [...el.querySelectorAll('app-spells-tab li')].find((x) =>
      x.textContent!.includes(spell.spell.name),
    )!;
    button(li, 'Cast').click();
    await fixture.whenStable();
    const after = before - spell.cost;
    expect(store.view()!.pools.magicka.current).toBe(after);

    rollMode.ask.mockResolvedValueOnce(null);
    button(document.querySelector('app-roll-results')!, 'Roll to hit').click();
    await fixture.whenStable();
    expect(rollLines()).toHaveLength(0);

    rollMode.ask.mockResolvedValueOnce({ mode: 'advantage' });
    button(document.querySelector('app-roll-results')!, 'Roll to hit').click();
    await fixture.whenStable();
    expect(rollLines()).toHaveLength(1);
    expect(store.view()!.pools.magicka.current).toBe(after);
    expect(button(document.querySelector('app-roll-results')!, 'Roll to hit')).toBeUndefined();
  });

  it('reads one scroll with advantage, and none when cancelled', async () => {
    const { get, store, row } = await render({
      items: [item('scroll-of-firebite', { quantity: 3 })],
      rolls: [
        [2, 20],
        [15, 20],
      ],
    });
    const actions = get(InventoryActions);
    rollMode.ask.mockResolvedValueOnce(null);
    expect(await actions.readScroll(row('Firebite'))).toBeNull();
    expect(row('Firebite').quantity).toBe(3);

    rollMode.ask.mockResolvedValueOnce({ mode: 'advantage' });
    const outcome = await actions.readScroll(row('Firebite'));
    // The 2 alone would have failed.
    expect(outcome!.headline!.tone).toBe('success');
    expect(outcome!.twoDice!.dice.map((d) => d.value)).toEqual([2, 15]);
    expect(row('Firebite').quantity).toBe(2);
    expect(backend.commitInventory).toHaveBeenCalledTimes(1);
    expectOneCheck();
    expect(store.view()!.pools.magicka.current).toBe(store.view()!.pools.magicka.max);
  });

  it('recharging uses up one gem, and none when cancelled', async () => {
    const { get, row } = await render({
      items: [
        item('ring-of-fireball', { equipped: true, charge: 0 }),
        item('petty-soul-gem', { soul: 20 }),
        item('petty-soul-gem', { soul: 20 }),
      ],
      rolls: [
        [2, 20],
        [15, 20],
      ],
    });
    const actions = get(InventoryActions);
    vi.spyOn(TestBed.inject(RechargeDialogService), 'pick').mockImplementation(
      async (data) => data.options[0].key,
    );
    const gems = () => backend.items.filter((i) => i.catalogId === 'petty-soul-gem').length;
    rollMode.ask.mockResolvedValueOnce(null);
    expect(await actions.recharge(row('Petty Soul Gem'))).toBeNull();
    expect(gems()).toBe(2);

    rollMode.ask.mockResolvedValueOnce({ mode: 'advantage' });
    await actions.recharge(row('Petty Soul Gem'));
    expect(gems()).toBe(1);
    expect(backend.items.find((i) => i.catalogId === 'ring-of-fireball')!.charge).toBe(20);
    expectOneCheck();
  });

  it('brewing with Steady Hands is advantage: one line, each ingredient lost once', async () => {
    const { get, store, row } = await render({
      character: testCharacter(
        { name: 'Manami', raceId: 'nord', classId: 'warrior', fightingStyle: 'Sword and Board' },
        { level: 14, levelHistory: historyTo(14, { 3: { subclassId: 'knight' } }) },
      ),
      items: [item('apprentices-mortar-and-pestle')],
      rolls: [
        [2, 20],
        [18, 20],
      ],
    });
    await store.loadFullCatalog();
    // Two ingredients that share an effect.
    const all = [...store.catalog().values()].filter((e) => e.ingredientEffects);
    const pair = all.flatMap((a) =>
      all
        .filter((b) => b.id > a.id)
        .filter((b) => a.ingredientEffects!.some((e) => b.ingredientEffects!.includes(e)))
        .map((b) => [a, b] as const),
    )[0];
    backend.setItems([...backend.items, ...pair.map((e) => item(e.id, { quantity: 2 }))]);
    vi.spyOn(TestBed.inject(BrewDialogService), 'open').mockImplementation(async (data) =>
      data.options.map((o) => o.key),
    );
    const actions = get(InventoryActions);
    rollMode.ask.mockResolvedValueOnce(null);
    expect(await actions.brew()).toBeNull();
    expect(pair.map((e) => row(e.name).quantity)).toEqual([2, 2]);

    const outcome = await actions.brew();
    expect(rollMode.ask.mock.lastCall![0].sources).toEqual([
      { mode: 'advantage', source: 'Steady Hands', situation: null },
    ]);
    expect(outcome!.twoDice!.label).toBe('Advantage (Steady Hands)');
    expectOneCheck();
    expect(pair.map((e) => row(e.name).quantity)).toEqual([1, 1]);
  });

  it('Indomitable rerolls with the same mode and spends one use', async () => {
    const { fixture, el, store } = await render({
      character: warrior(13),
      rolls: [
        [3, 20],
        [5, 20],
        [12, 20],
        [19, 20],
      ],
    });
    const left = () => store.view()!.features.find((f) => f.id === 'indomitable')!.uses!.left;
    [...el.querySelectorAll<HTMLButtonElement>('app-attributes-panel [role="tab"]')][1].click();
    await fixture.whenStable();
    rollMode.ask.mockResolvedValueOnce({ mode: 'disadvantage' });
    el.querySelector<HTMLButtonElement>('app-saves-list app-roll-button button')!.click();
    await fixture.whenStable();
    expect(left()).toBe(1);
    button(document.querySelector('app-roll-results')!, 'Reroll (Indomitable').click();
    await fixture.whenStable();
    // Not asked again: the same mode, two new dice, the lower kept.
    expect(rollMode.ask).toHaveBeenCalledTimes(1);
    expect(rollLines()).toHaveLength(2);
    expect(rollLines()[0].text).toContain('with disadvantage: 12 / 19 → 12');
    expect(left()).toBe(0);
  });

  it('a reroll of own dice asks for new dice in the same mode', async () => {
    const { fixture, el } = await render({ character: warrior(13), rolls: [[3, 20]] });
    [...el.querySelectorAll<HTMLButtonElement>('app-attributes-panel [role="tab"]')][1].click();
    await fixture.whenStable();
    rollMode.ask
      .mockResolvedValueOnce({ mode: 'advantage', dice: [2, 4] })
      .mockResolvedValueOnce({ mode: 'advantage', dice: [11, 4] });
    el.querySelector<HTMLButtonElement>('app-saves-list app-roll-button button')!.click();
    await fixture.whenStable();
    button(document.querySelector('app-roll-results')!, 'Reroll (Indomitable').click();
    await fixture.whenStable();
    expect(rollMode.ask.mock.lastCall![0].fixedMode).toBe('advantage');
    expect(rollLines()[0].text).toContain('with advantage: 11 / 4 → 11');
  });

  it('Relentless Fury counts one try, with both dice in its line', async () => {
    const character = testBarbarian(15, {
      activeFeatures: { 'feature:battle-fury': '' },
      resources: { health: 0, magicka: 5, fatigue: 5, hitDiceSpent: 0 },
    });
    const { get, store } = await render({
      character,
      rolls: [
        [2, 20],
        [18, 20],
      ],
    });
    const runner = get(FeatureRunner);
    const fury = () => store.view()!.features.find((f) => f.id === 'relentless-fury')!;
    rollMode.ask.mockResolvedValueOnce(null);
    expect(await runner.use(fury())).toBeNull();
    expect(store.state()!.powerUses['feature:relentless-fury']).toBeUndefined();

    rollMode.ask.mockResolvedValueOnce({ mode: 'advantage' });
    const outcome = await runner.use(fury());
    expect(store.state()!.powerUses['feature:relentless-fury']).toBe(1);
    expect(outcome!.detail).toContain('2 / 18 → 18 with advantage');
    expect(store.view()!.pools.health.current).toBe(1);
  });

  describe('the choice dialog', () => {
    const dialog = () => document.querySelector('app-roll-mode-dialog')!;
    const radios = () => [...dialog().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const settle = (fixture: { whenStable(): Promise<unknown> }) => fixture.whenStable();

    it('pre-selects with the reason, can be changed, and Escape cancels', async () => {
      const { fixture, el } = await render({
        character: warrior(1, { conditions: condition('prone') }),
        items: [sword()],
        rolls: [
          [17, 20],
          [6, 20],
        ],
        realDialog: true,
      });
      const attack = el.querySelector<HTMLButtonElement>(
        'app-attacks-panel app-roll-button button',
      )!;
      attack.click();
      await settle(fixture);
      expect(radios().map((r) => r.checked)).toEqual([false, false, true]);
      expect(dialog().textContent).toContain('Disadvantage: Prone');
      expect(document.activeElement).toBe(radios()[2]);
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
      );
      await settle(fixture);
      expect(dialog()).toBeNull();
      expect(log.entries()).toHaveLength(0);

      attack.click();
      await settle(fixture);
      radios()[0].click();
      await settle(fixture);
      button(dialog(), 'Roll').click();
      await settle(fixture);
      expect(rollLines()).toHaveLength(1);
      expect(rollLines()[0].text).not.toContain('disadvantage');
      expect(document.querySelector('app-roll-results')!.textContent).toContain('d20 (17)');
    });

    it('a hint starts unselected; one click selects its mode and names it in the Journal', async () => {
      // A High Elf: two situational sources on saves.
      const { fixture, el } = await render({
        rolls: [
          [17, 20],
          [6, 20],
        ],
        realDialog: true,
      });
      [...el.querySelectorAll<HTMLButtonElement>('app-attributes-panel [role="tab"]')][1].click();
      await settle(fixture);
      el.querySelector<HTMLButtonElement>('app-saves-list app-roll-button button')!.click();
      await settle(fixture);
      const hint = button(dialog(), 'Advantage against common diseases (Highborn)');
      const pressed = () => hint.getAttribute('aria-pressed');
      expect(radios()[0].checked).toBe(true);
      expect(pressed()).toBe('false');
      hint.click();
      await settle(fixture);
      expect(radios()[1].checked).toBe(true);
      expect(pressed()).toBe('true');
      // Again takes it back; changing the mode by hand drops it too.
      hint.click();
      await settle(fixture);
      expect(radios()[0].checked).toBe(true);
      hint.click();
      await settle(fixture);
      radios()[2].click();
      await settle(fixture);
      expect(pressed()).toBe('false');
      hint.click();
      await settle(fixture);
      button(dialog(), 'Roll').click();
      await settle(fixture);
      expect(rollLines()).toHaveLength(1);
      expect(rollLines()[0].text).toContain('with advantage (Highborn): 17 / 6 → 17');
    });

    it('asks for two d20 of your own with advantage, one when normal', async () => {
      const { fixture, el } = await render({ rolls: [[17, 20]], realDialog: true });
      el.querySelector<HTMLButtonElement>('app-skills-panel app-roll-button button')!.click();
      await settle(fixture);
      const fields = () => [...dialog().querySelectorAll<HTMLInputElement>('input.die')];
      dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      await settle(fixture);
      expect(fields()).toHaveLength(1);
      radios()[1].click();
      await settle(fixture);
      expect(fields()).toHaveLength(2);
      const type = (field: HTMLInputElement, text: string) => {
        field.value = text;
        field.dispatchEvent(new Event('input'));
      };
      type(fields()[0], '8');
      button(dialog(), 'Roll').click();
      await settle(fixture);
      expect(dialog().querySelector('[role="alert"]')!.textContent).toContain('both d20');
      type(fields()[1], '13');
      button(dialog(), 'Roll').click();
      await settle(fixture);
      expect(dialog()).toBeNull();
      expect(rollLines()[0].text).toContain('with advantage: 8 / 13 → 13');
      expect(rollLines()[0].detail).toContain('own dice');
    });

    it('leaves the cast result open while its hit roll is being chosen', async () => {
      const { fixture, el, store } = await render({ rolls: [[17, 20]], realDialog: true });
      const spell = store.view()!.spells.find((s) => s.hitParts)!;
      const li = [...el.querySelectorAll('app-spells-tab li')].find((x) =>
        x.textContent!.includes(spell.spell.name),
      )!;
      button(li, 'Cast').click();
      await settle(fixture);
      button(document.querySelector('app-roll-results')!, 'Roll to hit').click();
      await settle(fixture);
      radios()[0].click();
      button(dialog(), 'Roll').click();
      await settle(fixture);
      const results = document.querySelectorAll('app-roll-results .result');
      expect(results).toHaveLength(2);
      expect(results[1].textContent).toContain('d20 (17)');
    });
  });
});
