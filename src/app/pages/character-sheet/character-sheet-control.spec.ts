import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import creaturesJson from '../../../../public/data/creatures.json';
import { CreatureEffect, InventoryItem, WithId, normalizeCharacter } from '../../models';
import { creatureEffects } from '../../rules/creatures';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { item, testOf } from './logic/testing';
import { sheetProviders } from './sheet-testing';
import { SheetStore } from './sheet-store';

/** Taking over a creature on the real sheet: the save question, the picker, every source. */
describe('CharacterSheetPage, controlled creatures', () => {
  let fakes: ReturnType<typeof sheetProviders>;

  const creature = (o: Partial<CreatureEffect> = {}): CreatureEffect => ({
    id: 'c1',
    target: 'creature',
    kind: 'controlled',
    by: 'command',
    sourceKey: 'creature:wolf',
    name: 'Wolf',
    color: 'beasts',
    source: 'Command Creature',
    lost: 4,
    max: 27,
    temp: 0,
    duration: '6 rounds',
    ...o,
  });
  const scamp = (id = 's1') =>
    creature({
      id,
      kind: 'summon',
      by: undefined,
      max: undefined,
      lost: 0,
      sourceKey: 'creature:scamp',
      name: 'Scamp',
      color: 'daedra',
      source: 'Summon Scamp',
    });

  const sorcerer = (level = 20, effects: CreatureEffect[] = [], subclassId?: string) =>
    testOf('sorcerer', 'breton', level, subclassId ? { 3: { subclassId } } : {}, { effects });
  const woodElf = (effects: CreatureEffect[] = []) =>
    testOf('warrior', 'wood-elf', 3, {}, { effects });

  /** A homemade item holding these spells at full duration. */
  const homemade = (
    catalogId: string,
    kind: 'used' | 'strikes' | 'scroll',
    spells: string[],
    o: Partial<InventoryItem> = {},
  ) =>
    item(catalogId, {
      customName: 'Test Thing',
      customEnchantment: {
        kind,
        spells: spells.map((spellId) => ({ spellId, magnitude: null, duration: 3 })),
        fullCharge: 600,
        costPerUse: 200,
        saveDC: 17,
        spellAttack: 9,
      },
      ...o,
    });

  async function render(character = sorcerer(), items: WithId<InventoryItem>[] = []) {
    localStorage.clear();
    fakes = sheetProviders();
    fakes.files['creatures'] = creaturesJson;
    fakes.backend.docs.set('char-1', {
      ...character,
      campaignId: 'camp-1',
      knownSpells: ['summon-scamp', 'command-creature', 'command-humanoid'].map((spellId) => ({
        spellId,
        source: 'added',
      })),
    } as never);
    fakes.backend.items = items.map((i, n) => ({ ...i, id: `i${n}` }));
    fakes.initiative.active.set(true);
    fakes.initiative.list.set([
      {
        id: 'char-1',
        kind: 'character',
        characterId: 'char-1',
        ownerId: 'alice',
        name: 'Manami',
        value: 12,
        order: 1024,
        dmSet: false,
        updatedAt: null,
      },
    ]);
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: DICE_RANDOM, useValue: () => 0.95 },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    const el = fixture.nativeElement as HTMLElement;
    // Focus and clicks outside need the sheet in the page.
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 4; i++) await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await settle();
    const store = fixture.debugElement.injector.get(SheetStore);
    const find = (root: ParentNode, text: string) =>
      [...root.querySelectorAll('button')].find((x) => x.textContent!.trim().startsWith(text));
    const press = async (root: ParentNode, text: string) => {
      const b = find(root, text);
      if (!b) throw new Error(`No button "${text}"`);
      b.click();
      await settle();
    };
    const overlay = () => document.querySelector('.cdk-overlay-container')!;
    const popover = () =>
      document.querySelector<HTMLElement>('.cdk-overlay-container app-roll-results');
    const picker = () => document.querySelector<HTMLElement>('app-control-dialog');
    const lines = () => [...el.querySelectorAll<HTMLElement>('app-control-questions .question')];
    const cast = async (name: string, button = 'Cast') => {
      await press(el, 'Spells');
      const row = [...el.querySelectorAll('[app-spell-row]')].find((r) =>
        r.textContent!.includes(name),
      )!;
      await press(row, button);
    };
    /** Finds the creature in the picker, sets its Health, and takes it. */
    const take = async (name: string, health?: string) => {
      const search = picker()!.querySelector<HTMLInputElement>('input[type=search]')!;
      search.value = name;
      search.dispatchEvent(new Event('input'));
      await settle();
      const b = [...picker()!.querySelectorAll<HTMLButtonElement>('.results button.pick')].find(
        (x) => x.querySelector('.name')!.textContent === name,
      );
      if (!b) throw new Error(`${name} isn't offered`);
      b.click();
      await settle();
      expect(picker()!.textContent).toContain("Ask your DM if it's already hurt.");
      expect(picker()!.textContent).toContain('your DM should remove that enemy');
      if (health !== undefined) {
        const input = picker()!.querySelector<HTMLInputElement>('#control-health')!;
        input.value = health;
        input.dispatchEvent(new Event('input'));
      }
      await press(picker()!, 'Take control');
    };
    const row = (name: string) =>
      [...el.querySelectorAll('app-inventory-tab li')].find((r) => r.textContent!.includes(name))!;
    return {
      ...{ el, store, settle, press, find, overlay, popover, picker, lines, cast, take, row },
      panel: () => el.querySelector('app-creatures-panel')!,
      creatures: () => creatureEffects(store.state()!.effects),
      names: () => creatureEffects(store.state()!.effects).map((c) => c.name),
    };
  }

  afterEach(() => {
    document
      .querySelectorAll('.cdk-overlay-container, app-root, [ng-version]')
      .forEach((c) => c.remove());
  });

  const texts = () => fakes.log.entries().map((e) => e.text);
  const order = () => fakes.initiative.list().map((e) => ('name' in e ? e.name : null));

  it('Command Creature: magicka first, then the save; Yes, the picker, and the creature', async () => {
    const s = await render();
    const magicka = s.store.view()!.pools.magicka.current;
    await s.cast('Command Creature');
    expect(s.store.view()!.pools.magicka.current).toBeLessThan(magicka);
    expect(s.names()).toEqual([]);
    const text = s.popover()!.textContent!;
    expect(text).toMatch(/Targets make a Willpower save against DC \d+/);
    expect(text).toMatch(/Command Creature \(DC \d+\): did it fail its save\?/);
    await s.press(s.popover()!, 'Yes');
    await s.take('Wolf', '23');
    expect(s.creatures()).toMatchObject([
      {
        kind: 'controlled',
        by: 'command',
        name: 'Wolf',
        lost: 4,
        max: 27,
        temp: 0,
        duration: '6 rounds',
      },
    ]);
    expect(texts()[0]).toBe('Took control of Wolf (Command Creature, 23 / 27 Health, 6 rounds)');
    expect(s.panel().textContent).toContain('Health 23 / 27');
    expect(s.panel().textContent).toContain('Controlled · Command Creature');
    expect(order()).toEqual(['Manami', 'Wolf (Manami)']);
    // Answered everywhere (a click in the picker closes the result under it).
    expect(s.lines()).toHaveLength(0);
    expect(s.find(s.overlay(), 'Yes')).toBeUndefined();
  });

  it('No ends the question and does nothing more', async () => {
    const s = await render();
    await s.cast('Command Creature');
    const magicka = s.store.view()!.pools.magicka.current;
    await s.press(s.popover()!, 'No');
    expect(s.lines()).toHaveLength(0);
    expect(s.picker()).toBeNull();
    expect(s.names()).toEqual([]);
    expect(s.store.view()!.pools.magicka.current).toBe(magicka);
  });

  const closing: [string, (s: Awaited<ReturnType<typeof render>>) => Promise<void>][] = [
    ['Close', (s) => s.press(s.popover()!, 'Close')],
    [
      'Escape',
      async (s) => {
        s.popover()!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
        );
        await s.settle();
      },
    ],
    [
      'a click outside',
      async (s) => {
        document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        document.body.click();
        await s.settle();
      },
    ],
  ];
  for (const [how, close] of closing) {
    it(`closing the result with ${how} keeps the question on the sheet until it is answered`, async () => {
      const s = await render();
      await s.cast('Command Creature');
      await close(s);
      expect(s.popover()).toBeNull();
      expect(s.lines()).toHaveLength(1);
      expect(s.lines()[0].textContent).toMatch(
        /Command Creature \(DC \d+\): did it fail its save\?/,
      );
      const writes = JSON.stringify(s.store.state());
      expect(writes).not.toContain('fail its save');
      // Closing the picker keeps it too, and it can be opened again.
      await s.press(s.lines()[0], 'Yes');
      await s.press(s.picker()!, 'Cancel');
      expect(s.picker()).toBeNull();
      expect(s.lines()).toHaveLength(1);
      await s.press(s.lines()[0], 'Yes');
      await s.take('Wolf');
      expect(s.names()).toEqual(['Wolf']);
      expect(s.lines()).toHaveLength(0);
    });
  }

  it('each cast has its own line, and other rolls work meanwhile', async () => {
    const s = await render();
    await s.cast('Command Creature');
    await s.press(s.popover()!, 'Close');
    await s.cast('Command Humanoid');
    await s.press(s.popover()!, 'Close');
    expect(s.lines().map((l) => l.textContent!.split(' (')[0].trim())).toEqual([
      'Command Creature',
      'Command Humanoid',
    ]);
    const before = texts().length;
    s.el.querySelector<HTMLButtonElement>('app-skills-panel app-roll-button button')!.click();
    await s.settle();
    expect(texts().length).toBe(before + 1);
    await s.press(s.lines()[0], 'No');
    expect(s.lines()).toHaveLength(1);
    expect(s.lines()[0].textContent).toContain('Command Humanoid');
  });

  it('Command Humanoid: an NPC with a race and sex; Health follows the race', async () => {
    const s = await render();
    await s.cast('Command Humanoid');
    await s.press(s.popover()!, 'Yes');
    const search = s.picker()!.querySelector<HTMLInputElement>('input[type=search]')!;
    for (const god of ['Vivec', 'Dagoth Ur', 'Wolf']) {
      search.value = god;
      search.dispatchEvent(new Event('input'));
      await s.settle();
      const found = [...s.picker()!.querySelectorAll('.results .name')].map((n) => n.textContent);
      expect(found, god).not.toContain(god);
    }
    search.value = 'guard';
    search.dispatchEvent(new Event('input'));
    await s.settle();
    [...s.picker()!.querySelectorAll<HTMLButtonElement>('.results button.pick')]
      .find((b) => b.querySelector('.name')!.textContent === 'Guard')!
      .click();
    await s.settle();
    const race = s.picker()!.querySelector<HTMLSelectElement>('select.race')!;
    race.value = 'orc';
    race.dispatchEvent(new Event('change'));
    await s.settle();
    const input = s.picker()!.querySelector<HTMLInputElement>('#control-health')!;
    const max = Number(input.max);
    expect(input.value).toBe(String(max));
    for (const wrong of ['0', String(max + 1), '2.5', '']) {
      input.value = wrong;
      input.dispatchEvent(new Event('input'));
      await s.press(s.picker()!, 'Take control');
      expect(s.picker()!.textContent, wrong).toContain(`from 1 to ${max}`);
    }
    input.value = '5';
    input.dispatchEvent(new Event('input'));
    await s.press(s.picker()!, 'Take control');
    expect(s.creatures()[0]).toMatchObject({ name: 'Orc Guard', max, lost: max - 5 });
    expect(s.creatures()[0].sourceKey).toMatch(/^npc:guard:\d:orc:male$/);
    expect(s.panel().textContent).toContain(`Health 5 / ${max}`);
  });

  it('commanding replaces a summon, and a summon a commanded creature, with its Health', async () => {
    const s = await render(sorcerer(12, [scamp()]), [item('scroll-of-command-creature')]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Scroll of Command Creature'), 'Read');
    expect(fakes.confirm.ask).not.toHaveBeenCalled();
    // The scroll's row is gone; the scroll's own DC.
    expect(document.querySelector('app-roll-result-dialog')!.textContent).toContain(
      'Command Creature (DC 13): did it fail its save?',
    );
    await s.press(document.querySelector('app-roll-result-dialog')!, 'Close');
    expect(s.lines()).toHaveLength(1);
    fakes.confirm.ask.mockResolvedValueOnce(false);
    await s.press(s.lines()[0], 'Yes');
    await s.take('Wolf', '20');
    expect(fakes.confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Replace Scamp?' }),
    );
    expect(s.names()).toEqual(['Scamp']);
    expect(s.lines()).toHaveLength(1);
    await s.press(s.lines()[0], 'Yes');
    await s.take('Wolf', '20');
    expect(s.names()).toEqual(['Wolf']);
    expect(texts()[0]).toContain('(Scamp dismissed)');
    expect(s.creatures()[0]).toMatchObject({ maxFatigue: 11 });
    expect(s.creatures()[0]).not.toHaveProperty('maxMagicka');
    await s.cast('Summon Scamp');
    expect(s.names()).toEqual(['Scamp']);
    expect(texts()[0]).toContain('; Control of Wolf ended (20 / 27 Health)');
  });

  it('Twin Summons: two places, shared; Binder doubles summons, never control', async () => {
    const s = await render(sorcerer(20, [scamp()], 'necromancer'));
    await s.cast('Command Creature');
    await s.press(s.popover()!, 'Yes');
    await s.take('Wolf');
    expect(s.names()).toEqual(['Scamp', 'Wolf']);
    expect(s.store.view()!.creatureOwner.summonTimes).toBeGreaterThan(1);
    expect(s.creatures()[1]).toMatchObject({ duration: '6 rounds', temp: 0 });
    // Both places taken: the player picks which one goes.
    fakes.confirm.choose.mockResolvedValueOnce(s.creatures()[1].id);
    await s.cast('Summon Scamp');
    expect(fakes.confirm.choose).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Which creature does Scamp replace?' }),
    );
    expect(s.names()).toEqual(['Scamp', 'Scamp']);
  });

  it('Aryon’s Helper replaces commanded creatures too, never the other two kinds', async () => {
    const own = [
      creature({ id: 'b', by: 'beast-tongue', name: 'Rat', source: 'Beast Tongue' }),
      creature({ id: 'd', by: 'command-the-dead', name: 'Bonewalker', color: 'undead' }),
    ];
    const s = await render(sorcerer(12, [creature(), ...own]), [
      item('aryons-helper-right', { equipped: true }),
    ]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Aryon'), 'Use charge');
    expect(fakes.confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Replace Wolf?',
        message: expect.stringContaining('your control of Wolf ends'),
      }),
    );
    expect(s.names()).toEqual([
      'Rat',
      'Bonewalker',
      'Flame Atronach',
      'Frost Atronach',
      'Storm Atronach',
    ]);
    expect(texts()[0].match(/Control of Wolf ended \(23 \/ 27 Health\)/g)).toHaveLength(1);
  });

  it('Scourge brings two, so a commanded creature goes as well', async () => {
    const s = await render(testOf('warrior', 'nord', 12, {}, { effects: [creature()] }), [
      item('scourge', { equipped: true }),
    ]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Scourge'), 'Use charge');
    expect(fakes.confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Replace Wolf?' }),
    );
    expect(s.names()).toEqual(['Dremora', 'Scamp']);
    expect(texts()[0]).toContain('Control of Wolf ended (23 / 27 Health)');
  });

  it('a DM’s items: bound spells with their DC, and a copy of the Dominator’s enchantment', async () => {
    const amulet = (name: string, enchantment: unknown) =>
      item('custom-item', {
        equipped: true,
        custom: {
          category: 'clothing',
          name,
          description: '',
          weight: 1,
          price: null,
          enchantment,
          stats: { slot: 'amulet', quality: null },
        } as never,
      });
    const s = await render(sorcerer(), [
      amulet('Leash', {
        from: 'spells',
        kind: 'used',
        spells: [{ spellId: 'command-humanoid', magnitude: null, duration: 2 }],
        fullCharge: 600,
        costPerUse: 200,
        saveDC: 19,
        spellAttack: 9,
      }),
    ]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Leash'), 'Use charge');
    expect(s.lines()[0].textContent).toContain('Leash: Command Humanoid (DC 19)');
    await s.press(s.lines()[0], 'Yes');
    await expect(s.take('Vivec')).rejects.toThrow("isn't offered");
    await s.take('Divayth Fyr');
    expect(s.creatures()[0]).toMatchObject({ name: 'Divayth Fyr', duration: '2 rounds' });

    TestBed.resetTestingModule();
    const t = await render(sorcerer(), [
      amulet('Old Collar', { from: 'armory', itemId: 'amulet-of-domination' }),
    ]);
    await t.press(t.el, 'Inventory');
    await t.press(t.row('Old Collar'), 'Use charge');
    await t.press(t.lines()[0], 'Yes');
    expect(t.picker()!.textContent).toContain('Level 10 or lower.');
  });

  it('an older character, saved before any of this, takes control like a new one', async () => {
    const old = { ...sorcerer() } as Record<string, unknown>;
    for (const key of ['effects', 'activeFeatures', 'addedDefenses', 'tempHealth']) delete old[key];
    const s = await render(normalizeCharacter(old as never) as never);
    expect(s.lines()).toHaveLength(0);
    expect(s.names()).toEqual([]);
    await s.cast('Command Creature');
    await s.press(s.popover()!, 'Yes');
    await s.take('Wolf');
    expect(s.names()).toEqual(['Wolf']);
  });

  it('the Amulet: its own DC and duration, creatures and people up to level 10', async () => {
    const s = await render(sorcerer(), [item('amulet-of-domination', { equipped: true })]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Amulet of Domination'), 'Use charge');
    expect(s.lines()[0].textContent).toContain('Amulet of Domination (DC 15)');
    await s.press(s.lines()[0], 'Yes');
    expect(s.picker()!.textContent).toContain('Level 10 or lower.');
    await expect(s.take('Divayth Fyr')).rejects.toThrow("isn't offered");
    await s.take('Goblin');
    expect(s.creatures()[0]).toMatchObject({
      by: 'command',
      source: 'Amulet of Domination',
      duration: '5 rounds',
    });
  });

  it('homemade items: Used with two spells asks twice, at the made strength', async () => {
    const s = await render(sorcerer(), [
      homemade('amulet-of-domination', 'used', ['command-creature', 'command-humanoid'], {
        catalogId: 'exquisite-amulet',
        equipped: true,
      }),
    ]);
    await s.press(s.el, 'Inventory');
    await s.press(s.row('Test Thing'), 'Use charge');
    expect(s.lines().map((l) => l.querySelector('span')!.textContent)).toEqual([
      'Test Thing: Command Creature (DC 17): did it fail its save?',
      'Test Thing: Command Humanoid (DC 17): did it fail its save?',
    ]);
    await s.press(s.lines()[0], 'Yes');
    await s.take('Wolf');
    expect(s.creatures()[0].duration).toBe('3 rounds');
    expect(s.lines()).toHaveLength(1);
  });

  it('a Strikes weapon asks after its damage roll', async () => {
    const s = await render(sorcerer(), [
      homemade('daedric-dagger', 'strikes', ['command-creature'], { equipped: true }),
    ]);
    const attacks = s.el.querySelector('app-attacks-panel')!;
    const roll = [...attacks.querySelectorAll('button')].find((b) =>
      /damage/i.test(b.getAttribute('aria-label') ?? b.textContent!),
    )!;
    roll.click();
    await s.settle();
    expect(s.lines()[0].textContent).toContain('Test Thing: Command Creature (DC 17)');
  });

  it('Command the Dead: the use, then the Conjuration DC; no summon place, back on a rest', async () => {
    const s = await render(sorcerer(12, [scamp()], 'necromancer'));
    const use = async () => {
      const row = [
        ...s.el.querySelectorAll('app-powers-panel app-feature-row, app-feature-row'),
      ].find((r) => r.textContent!.includes('Command the Dead'))!;
      await s.press(row, 'Use');
    };
    await use();
    const feature = () => s.store.view()!.features.find((f) => f.id === 'command-the-dead')!;
    expect(feature().uses!.left).toBe(0);
    const dc = feature().dcs[0].value;
    expect(s.lines()[0].textContent).toContain(`Command the Dead (DC ${dc}): did it fail`);
    await s.press(s.lines()[0], 'Yes');
    await expect(s.take('Wolf')).rejects.toThrow("isn't offered");
    await s.take('Bonewalker', '30');
    expect(s.names()).toEqual(['Scamp', 'Bonewalker']);
    expect(s.creatures()[1]).toMatchObject({ by: 'command-the-dead', duration: '1 minute' });
    // Bone Armor; no Deathly Strength or Empowered Summons on it.
    expect(s.store.view()!.ac.parts.some((p) => p.label === 'Bone Armor')).toBe(true);
    expect(s.panel().textContent).toContain('Health 30 / 44');
    await s.press(s.el, 'Short rest');
    expect(s.names()).toEqual(['Scamp']);
    expect(texts()[0]).toContain('Control of Bonewalker ended (30 / 44 Health)');
    expect(feature().uses!.left).toBe(1);
  });

  it('Beast Tongue: no save; closing the picker spends nothing, then one write for both', async () => {
    const s = await render(woodElf([scamp()]));
    const tongue = () => s.store.view()!.features.find((f) => f.id === 'beast-tongue')!;
    const row = () =>
      [...s.el.querySelectorAll('app-feature-row')].find((r) =>
        r.textContent!.includes('Beast Tongue'),
      )!;
    const lines = texts().length;
    await s.press(row(), 'Use');
    await s.press(s.picker()!, 'Cancel');
    expect(tongue().uses!.left).toBe(1);
    expect(texts()).toHaveLength(lines);
    expect(s.lines()).toHaveLength(0);
    await s.press(row(), 'Use');
    await expect(s.take('Scamp')).rejects.toThrow("isn't offered");
    await s.take('Wolf');
    expect(tongue().uses!.left).toBe(0);
    expect(s.names()).toEqual(['Scamp', 'Wolf']);
    expect(fakes.confirm.ask).not.toHaveBeenCalled();
    expect(texts()).toHaveLength(lines + 1);
    expect(texts()[0]).toMatch(
      /^Used Beast Tongue.*; Took control of Wolf \(Beast Tongue, 27 \/ 27 Health, 10 minutes\)$/,
    );
    await s.press(s.el, 'Long rest');
    expect(s.names()).toEqual([]);
    expect(texts().find((t) => t.startsWith('Long rest'))).toContain(
      'Control of Wolf ended (27 / 27 Health)',
    );
  });

  it('End control logs its Health; at 0 it dies without a question; both leave the order', async () => {
    const s = await render(sorcerer(12, [creature()]));
    await s.press(s.panel(), 'Add to initiative');
    expect(order()).toEqual(['Manami', 'Wolf (Manami)']);
    await s.press(s.panel(), 'End control');
    expect(texts()[0]).toBe('Control of Wolf ended (23 / 27 Health)');
    expect(order()).toEqual(['Manami']);
  });

  it('dies at 0 Health', async () => {
    const s = await render(sorcerer(12, [creature()]));
    const input = s.panel().querySelector<HTMLInputElement>('app-health-form input[type=number]')!;
    input.value = '23';
    input.dispatchEvent(new Event('input'));
    await s.settle();
    await s.press(s.panel(), 'Damage');
    expect(texts()[0]).toBe('Wolf took 23 damage (Health 23 → 0) and dies');
    expect(fakes.confirm.choose).not.toHaveBeenCalled();
    expect(s.names()).toEqual([]);
  });
});
