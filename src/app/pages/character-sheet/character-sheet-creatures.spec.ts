import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import creaturesJson from '../../../../public/data/creatures.json';
import { CreatureEffect, InitiativeEntry, WithId } from '../../models';
import { creatureEffects } from '../../rules/creatures';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { item, testOf } from './logic/testing';
import { sheetProviders } from './sheet-testing';
import { SheetStore } from './sheet-store';

/** Summons and companions on the real sheet: casting, taming, Health, rolls, the order. */
describe('CharacterSheetPage, creatures', () => {
  let fakes: ReturnType<typeof sheetProviders>;

  const creature = (o: Partial<CreatureEffect> = {}): CreatureEffect => ({
    id: 'c1',
    target: 'creature',
    kind: 'summon',
    sourceKey: 'creature:scamp',
    name: 'Scamp',
    color: 'daedra',
    source: 'Summon Scamp',
    lost: 0,
    temp: 0,
    duration: '10 rounds',
    ...o,
  });
  const owner = (value = 12): WithId<InitiativeEntry> => ({
    id: 'char-1',
    kind: 'character',
    characterId: 'char-1',
    ownerId: 'alice',
    name: 'Manami',
    value,
    order: 1024,
    dmSet: false,
    updatedAt: null,
  });

  async function render(character = testOf('sorcerer', 'breton', 10), inOrder = false) {
    localStorage.clear();
    fakes = sheetProviders();
    fakes.files['creatures'] = creaturesJson;
    fakes.backend.docs.set('char-1', {
      ...character,
      campaignId: 'camp-1',
      knownSpells: ['summon-scamp', 'summon-skeletal-minion'].map((spellId) => ({
        spellId,
        source: 'added',
      })),
    } as never);
    fakes.backend.items = [
      { ...item('aryons-helper-right', { equipped: true }), id: 'helper' },
      { ...item('scamp-slinker-belt', { equipped: true }), id: 'belt' },
    ];
    if (inOrder) {
      fakes.initiative.active.set(true);
      fakes.initiative.list.set([owner()]);
    }
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        // Every d20 shows 14.
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    const settle = async () => {
      for (let i = 0; i < 4; i++) await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const store = fixture.debugElement.injector.get(SheetStore);
    const press = async (root: ParentNode, text: string) => {
      const b = [...root.querySelectorAll('button')].find((x) =>
        x.textContent!.trim().startsWith(text),
      );
      if (!b) throw new Error(`No button "${text}"`);
      b.click();
      await settle();
    };
    const type = async (root: ParentNode, amount: string, damage = '') => {
      const input = root.querySelector<HTMLInputElement>('app-health-form input[type=number]')!;
      input.value = amount;
      input.dispatchEvent(new Event('input'));
      const select = root.querySelector<HTMLSelectElement>('app-health-form select')!;
      select.value = damage;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    const cast = async (name: string) => {
      await press(el, 'Spells');
      const row = [...el.querySelectorAll('[app-spell-row]')].find((r) =>
        r.textContent!.includes(name),
      )!;
      await press(row, 'Cast');
    };
    return {
      el,
      store,
      press,
      type,
      cast,
      settle,
      panel: () => el.querySelector('app-creatures-panel')!,
      names: () => creatureEffects(store.state()!.effects).map((c) => c.name),
    };
  }

  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((c) => c.remove()));

  const texts = () => fakes.log.entries().map((e) => e.text);
  const order = () => fakes.initiative.list().map((e) => ('name' in e ? e.name : null));

  it('casting a summon adds the creature with its stat block, and to the order', async () => {
    const { panel, cast, names, el } = await render(undefined, true);
    expect(panel()).toBeNull();
    await cast('Summon Scamp');
    expect(names()).toEqual(['Scamp']);
    expect(texts()[0]).toMatch(/^Cast Summon Scamp.*; Scamp appears, \d+ rounds/);
    expect(panel().textContent).toContain('Scamp (Manami)');
    expect(panel().textContent).toMatch(/Health \d+ \/ \d+/);
    expect(order()).toEqual(['Manami', 'Scamp (Manami)']);
    const drawer = el.querySelector('#drawer-initiative')!.textContent!;
    expect(drawer).toContain('Scamp (Manami)');
    expect(drawer).toContain('(yours)');
  });

  it('a second summon asks first; Cancel spends nothing, Replace swaps them', async () => {
    const { cast, names, store } = await render(testOf('sorcerer', 'breton', 5), true);
    await cast('Summon Scamp');
    const magicka = store.view()!.pools.magicka.current;
    fakes.confirm.ask.mockResolvedValueOnce(false);
    await cast('Summon Skeletal Minion');
    expect(names()).toEqual(['Scamp']);
    expect(store.view()!.pools.magicka.current).toBe(magicka);
    await cast('Summon Skeletal Minion');
    expect(names()).toEqual(['Skeletal Minion']);
    expect(store.view()!.pools.magicka.current).toBeLessThan(magicka);
    expect(order()).toEqual(['Manami', 'Skeletal Minion (Manami)']);
  });

  it('items that summon do the same; Aryon’s Helper brings all three', async () => {
    const { el, press, names } = await render();
    await press(el, 'Inventory');
    const row = (name: string) =>
      [...el.querySelectorAll('app-inventory-tab li')].find((r) => r.textContent!.includes(name))!;
    await press(row('Scamp Slinker Belt'), 'Use charge');
    expect(names()).toEqual(['Scamp']);
    await press(row('Aryon'), 'Use charge');
    expect(fakes.confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Replace Scamp?' }),
    );
    expect(names()).toEqual(['Flame Atronach', 'Frost Atronach', 'Storm Atronach']);
  });

  it('damage lowers its Health and bar; at 0 a summon disappears from the sheet and the order', async () => {
    const { panel, cast, press, type, names } = await render(undefined, true);
    await cast('Summon Scamp');
    await type(panel(), '3');
    await press(panel(), 'Damage');
    expect(texts()[0]).toMatch(/^Scamp took 3 damage/);
    const bar = () => fakes.initiative.list().find((e) => e.kind === 'creature')?.bar;
    await type(panel(), '20');
    await press(panel(), 'Damage');
    if (names().length) expect(bar()).toBeLessThan(100);
    await type(panel(), '500');
    await press(panel(), 'Damage');
    expect(texts()[0]).toContain('→ 0) and disappears');
    expect(names()).toEqual([]);
    expect(order()).toEqual(['Manami']);
  });

  it('Dismiss removes it and its place; the DM removing it leaves "Add to initiative"', async () => {
    const { panel, cast, press, settle } = await render(undefined, true);
    await cast('Summon Scamp');
    fakes.initiative.list.update((l) => l.filter((e) => e.kind !== 'creature'));
    await settle();
    expect(order()).toEqual(['Manami']);
    await press(panel(), 'Add to initiative');
    expect(order()).toEqual(['Manami', 'Scamp (Manami)']);
    await press(panel(), 'Dismiss');
    expect(texts()).toContain('Dismissed Scamp');
    expect(order()).toEqual(['Manami']);
  });

  it('rolls from its stat block and logs them as rolls', async () => {
    const { panel, cast, press } = await render();
    await cast('Summon Scamp');
    await press(panel(), 'Stat block and rolls');
    const dialog = document.querySelector('app-creature-dialog')!;
    expect(dialog.querySelector('app-stat-block')!.textContent).toContain('Scamp (Manami)');
    await press(dialog.querySelector('app-stat-block')!, 'Roll to hit');
    expect(dialog.querySelector('app-last-roll')!.textContent).toContain('to hit');
    expect(fakes.log.entries()[0]).toMatchObject({ kind: 'roll' });
    expect(texts()[0]).toMatch(/^Scamp \(Manami\): .*\d+ to hit$/);
    await press(dialog.querySelector('app-last-roll')!, 'Roll damage');
    expect(texts()[0]).toMatch(/^Scamp \(Manami\): .*damage: \d+/);
  });

  describe('magicka and fatigue', () => {
    const stored = (store: SheetStore) => creatureEffects(store.state()!.effects)[0];
    const pool = async (
      r: Awaited<ReturnType<typeof render>>,
      root: ParentNode,
      name: string,
      amount: string,
      label = 'Spend',
    ) => {
      const input = root.querySelector<HTMLInputElement>(`app-pools-form input[id$="-${name}"]`)!;
      input.value = amount;
      input.dispatchEvent(new Event('input'));
      await r.press(input.closest('form')!, label);
    };
    const note = (root: ParentNode) =>
      root.querySelector('app-pools-form .result')!.textContent!.trim();

    it('spends and collapses: one Journal line each, and the order gets only the mark', async () => {
      const r = await render(undefined, true);
      await r.cast('Summon Scamp');
      expect(r.panel().textContent).toContain('Magicka 20 / 20');
      await pool(r, r.panel(), 'fatigue', '4');
      expect(stored(r.store).fatigueSpent).toBe(4);
      expect(texts()[0]).toBe('Scamp: 4 fatigue spent (12 → 8)');
      expect(note(r.panel())).toBe('4 fatigue spent (12 → 8).');
      await pool(r, r.panel(), 'fatigue', '8');
      const entry = fakes.initiative.list().find((e) => e.kind === 'creature')!;
      expect(entry).toMatchObject({ collapsed: true, bar: 100 });
      expect(entry).not.toHaveProperty('fatigueSpent');
      expect(r.panel().querySelector('.mark')!.textContent).toBe('Collapsed');
      await r.press(r.panel(), 'Regain 1');
      expect(texts()[0]).toBe('Scamp: 1 fatigue regained (0 → 1): no longer collapsed');
      expect(fakes.initiative.list().find((e) => e.kind === 'creature')).toMatchObject({
        collapsed: false,
      });
    });

    it('a cost button in its stat block pays; refused when there isn’t enough', async () => {
      const r = await render();
      await r.cast('Summon Scamp');
      await r.press(r.panel(), 'Stat block and rolls');
      const dialog = document.querySelector('app-creature-dialog')!;
      const block = dialog.querySelector('app-stat-block')!;
      await r.press(block, 'Spend 7 magicka');
      await r.press(block, 'Spend 7 magicka');
      expect(stored(r.store).magickaSpent).toBe(14);
      expect(texts()[0]).toBe('Scamp: Fireball: 7 magicka paid (13 → 6)');
      const lines = texts().length;
      await r.press(block, 'Spend 7 magicka');
      expect(note(dialog)).toContain('Not enough magicka for Fireball (needs 7, 6 left)');
      expect(stored(r.store).magickaSpent).toBe(14);
      expect(texts()).toHaveLength(lines);
      // Its d20 rolls have the band.
      await r.press(block, 'Roll to hit');
      expect(dialog.querySelector('app-last-roll')!.textContent).toContain('Fatigue');
    });

    it('a short rest restores fatigue, a long rest magicka too', async () => {
      const spent = { magickaSpent: 3, fatigueSpent: 5 };
      const r = await render(beastmaster(5, [beast(spent)]));
      await r.press(r.el, 'Short rest');
      expect(stored(r.store).fatigueSpent ?? 0).toBe(0);
      expect(stored(r.store).magickaSpent).toBe(3);
      expect(texts().join()).toContain('Cliff Racer regained all its fatigue');
      await r.press(r.el, 'Long rest');
      expect(stored(r.store).magickaSpent ?? 0).toBe(0);
    });

    it('ending control says what is left, from the copied maximums', async () => {
      const wolf = creature({
        kind: 'controlled',
        by: 'command',
        sourceKey: 'creature:wolf',
        name: 'Wolf',
        max: 27,
        lost: 4,
        maxFatigue: 11,
      });
      const r = await render(testOf('sorcerer', 'breton', 10, {}, { effects: [wolf] }));
      await pool(r, r.panel(), 'fatigue', '5');
      await r.press(r.panel(), 'End control');
      expect(texts()[0]).toBe('Control of Wolf ended (23 / 27 Health, 6 / 11 fatigue)');
    });
  });

  const beastmaster = (level: number, effects: CreatureEffect[] = []) =>
    testOf('archer', 'wood-elf', level, { 3: { subclassId: 'beastmaster' } }, { effects });
  const beast = (o: Partial<CreatureEffect> = {}) =>
    creature({
      kind: 'companion',
      sourceKey: 'creature:cliff-racer',
      name: 'Cliff Racer',
      color: 'beasts',
      source: 'Green Pact Taming',
      duration: null,
      ...o,
    });

  async function openTaming(panel: Element, settle: () => Promise<void>) {
    const details = panel.querySelector<HTMLDetailsElement>('.tame')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    await settle();
  }

  it('a Beastmaster tames a beast up to their level, with their numbers', async () => {
    const { panel, press, settle, store, names } = await render(beastmaster(5), true);
    await openTaming(panel(), settle);
    const options = [...panel().querySelectorAll('option')].map((o) => o.textContent!);
    const levels = options.map((o) => /level (\d+)/.exec(o)).filter(Boolean);
    expect(levels.length).toBeGreaterThan(3);
    expect(Math.max(...levels.map((m) => Number(m![1])))).toBeLessThanOrEqual(5);
    const select = panel().querySelector<HTMLSelectElement>('#tame-beast')!;
    select.value = 'creature:cliff-racer';
    select.dispatchEvent(new Event('change'));
    await settle();
    await press(panel().querySelector('.tame')!, 'Tame');
    expect(names()).toEqual(['Cliff Racer']);
    expect(texts()[0]).toMatch(/^Tamed Cliff Racer/);
    const racer = creaturesJson.creatures.find((c) => c.id === 'cliff-racer')!;
    const max = Math.max(racer.health, (racer.level + 5) * 5);
    expect(panel().textContent).toContain(`Health ${max} / ${max}`);
    expect(order()).toEqual(['Manami', 'Cliff Racer (Manami)']);
    // A second one asks which goes.
    fakes.confirm.choose.mockResolvedValueOnce(null);
    await press(panel().querySelector('.tame')!, 'Tame');
    expect(names()).toHaveLength(1);
    fakes.confirm.choose.mockResolvedValueOnce(store.state()!.effects[0].id);
    await press(panel().querySelector('.tame')!, 'Tame');
    expect(names()).toHaveLength(1);
    expect(texts()[0]).toContain('released Cliff Racer');
  });

  it('a companion at 0 Health asks: Cancel, it dies, or Apex Pack keeps it at 1', async () => {
    const { panel, press, type, store, names } = await render(beastmaster(20, [beast()]));
    const hit = async (answer: string | null) => {
      fakes.confirm.choose.mockResolvedValueOnce(answer);
      await type(panel(), '900');
      await press(panel(), 'Damage');
    };
    await hit(null);
    expect(creatureEffects(store.state()!.effects)[0].lost).toBe(0);
    expect(panel().textContent).toContain('No damage was dealt.');
    await hit('stands');
    expect(panel().textContent).toContain('Health 1 / ');
    const apex = () => store.view()!.features.find((f) => f.id === 'apex-pack')!;
    expect(apex().uses!.left).toBe(0);
    await hit('dies');
    const asked = fakes.confirm.choose.mock.calls.at(-1) as unknown as [
      { choices: { id: string }[] },
    ];
    expect(asked[0].choices.map((c) => c.id)).toEqual(['dies']);
    expect(names()).toEqual([]);
    expect(texts()[0]).toContain('and dies');
  });

  it('levelled down below its features, the companion stays with a notice', async () => {
    const { panel } = await render(beastmaster(2, [beast()]));
    expect(panel().textContent).toContain('You no longer have Green Pact Taming');
    expect(panel().textContent).toContain('Cliff Racer (Manami)');
  });

  it('a long rest ends summons and heals companions', async () => {
    const { el, press, names, store } = await render(
      beastmaster(5, [creature({ id: 's' }), beast({ lost: 7 })]),
    );
    await press(el, 'Long rest');
    expect(names()).toEqual(['Cliff Racer']);
    expect(creatureEffects(store.state()!.effects)[0].lost).toBe(0);
    expect(texts().find((t) => t.startsWith('Long rest'))).toMatch(
      /Scamp ended.*Cliff Racer healed 7/,
    );
  });

  it('the Sorcerer’s and Necromancer’s features change the summon', async () => {
    const necro = testOf(
      'sorcerer',
      'breton',
      20,
      { 3: { subclassId: 'necromancer' } },
      {
        effects: [
          creature({
            sourceKey: 'creature:skeletal-minion',
            name: 'Skeletal Minion',
            color: 'undead',
          }),
        ],
      },
    );
    const { store, press, cast, panel, names } = await render(necro);
    const view = store.view()!;
    expect(view.creatureOwner).toMatchObject({ limits: { summon: 2 }, summonTimes: 2 });
    expect(view.ac.parts.some((p) => p.label === 'Bone Armor' && p.value === 2)).toBe(true);
    await cast('Summon Scamp');
    expect(names()).toEqual(['Skeletal Minion', 'Scamp']);
    // Empowered Summons: 2 × level.
    expect(creatureEffects(store.state()!.effects)[1].temp).toBe(40);
    await press(panel(), 'Dismiss');
    expect(store.view()!.ac.parts.some((p) => p.label === 'Bone Armor')).toBe(false);
  });
});
