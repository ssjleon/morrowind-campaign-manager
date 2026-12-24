import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Character, KnownSpell, LevelEntry, SpellSchool } from '../../models';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { FeatureRunner } from './feature-runner';
import { testOf } from './logic/testing';
import { RollOutcome } from './roller';
import { SheetStore } from './sheet-store';
import { sheetProviders } from './sheet-testing';
import { SpellCaster } from './spell-caster';

/** Casting for magicka and for free: the same path from the Spells tab and the feature rows. */
describe('SpellCaster', () => {
  const known = (...ids: string[]): KnownSpell[] =>
    ids.map((spellId) => ({ spellId, source: 'added' }));
  const wizard = (level: number, schools: SpellSchool[], ...spells: string[]) =>
    testOf(
      'mage',
      'high-elf',
      level,
      { 3: { subclassId: 'wizard', choices: { 'arcane-devotion': schools } } },
      { knownSpells: known(...spells) },
    );
  /** 1 magicka left: enough for nothing. */
  const drained = { health: 5, magicka: 1, fatigue: 5, hitDiceSpent: 0 };

  async function open(character: Character) {
    localStorage.clear();
    const fakes = sheetProviders();
    fakes.backend.docs.set('char-1', { ...character, id: 'char-1' });
    const choose = vi.fn(async (): Promise<string | null> => null);
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: ConfirmService, useValue: { ask: vi.fn(async () => true), choose } },
        { provide: DICE_RANDOM, useValue: () => 0 }, // every die shows 1
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    const get = fixture.debugElement.injector;
    const store = get.get(SheetStore);
    const feature = (id: string) => store.view()!.features.find((f) => f.id === id)!;
    const lastLog = () => fakes.log.append.mock.lastCall?.[0].text;
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      caster: get.get(SpellCaster),
      runner: get.get(FeatureRunner),
      store,
      feature,
      choose,
      lastLog,
      log: fakes.log,
    };
  }
  const labels = (o: RollOutcome | null) => o!.followUps.map((f) => f.label);

  it('Grand Working casts God’s Frost for real: no magicka, one more die, its save DC', async () => {
    const start = { ...wizard(19, ['Destruction', 'Illusion'], 'gods-frost'), resources: drained };
    const { runner, feature, store, lastLog, log } = await open(start);
    const grand = feature('grand-working');
    const result = await runner.use(grand, { spellId: 'gods-frost' });
    expect(result!.problem).toBeUndefined();
    expect(labels(result)[0]).toContain('+ 1 die (Overcharge)');
    expect(result!.note).toMatch(/an Agility save against DC \d+ \(/);
    const damage = await result!.followUps[0].run();
    expect(damage!.total).toBe(11); // 10d6 + 1 die, all ones
    expect(store.state()!.resources!.magicka).toBe(1);
    expect(store.state()!.powerUses[grand.key]).toBe(1);
    expect(log.append.mock.calls[0][0]).toMatchObject({
      kind: 'cast',
      text: `Cast ${store.view()!.spells[0].spell.name} (Grand Working: no magicka, overcharged: +1 damage die; 0 of 1 left until your next long rest)`,
    });
    expect(lastLog()).toContain('damage: 11');

    // Used up: refused, and nothing more is written.
    const calls = log.append.mock.calls.length;
    const again = await runner.use(feature('grand-working'), { spellId: 'gods-frost' });
    expect(again!.problem).toBe(true);
    expect(log.append).toHaveBeenCalledTimes(calls);
  });

  it('the Spells tab offers "Cast free (Grand Working)" on every Master spell it works on', async () => {
    const { el, fixture, store } = await open(
      wizard(19, ['Destruction', 'Conjuration'], 'gods-frost', 'summon-golden-saint', 'firebite'),
    );
    const buttons = () =>
      [...el.querySelectorAll<HTMLButtonElement>('app-spells-tab button')].filter((b) =>
        b.textContent!.includes('Cast free (Grand Working)'),
      );
    expect(buttons()).toHaveLength(2);
    buttons()[0].click();
    await fixture.whenStable();
    expect(store.state()!.powerUses['feature:grand-working']).toBe(1);
    expect(el.querySelector('app-spells-tab')!.textContent).toContain(
      'Grand Working: free and overcharged, 0 of 1 left until your next long rest',
    );
  });

  it('a summon lasts twice as long without asking', async () => {
    const { caster, choose } = await open(
      wizard(19, ['Conjuration', 'Illusion'], 'summon-golden-saint'),
    );
    const result = await caster.castFree('summon-golden-saint', 'feature:grand-working');
    expect(choose).not.toHaveBeenCalled();
    expect(result!.note).toContain('Overcharge: lasts twice as long (12 rounds).');
  });

  it('asks when an overcharge has a choice; cancelling spends nothing', async () => {
    const { caster, choose, store, log } = await open(
      wizard(6, ['Destruction', 'Illusion'], 'paralysis'),
    );
    expect(await caster.cast('paralysis', true)).toBeNull();
    expect(choose).toHaveBeenCalledTimes(1);
    expect(log.append).not.toHaveBeenCalled();
    expect(store.state()!.resources).toBeNull();

    const dc = store.view()!.spells[0].saveDC!;
    choose.mockResolvedValueOnce('dc');
    const stronger = await caster.cast('paralysis', true);
    expect(stronger!.note).toContain(`DC ${dc + 2} (`);
    expect(stronger!.note).toContain('Overcharge 2');
    expect(stronger!.note).not.toContain('twice as long');

    choose.mockResolvedValueOnce('duration');
    const longer = await caster.cast('paralysis', true);
    expect(longer!.note).toContain(`DC ${dc} (`);
    expect(longer!.note).toContain('lasts twice as long');
  });

  it('Battle Magus: the spell also lands without a hit roll, doubled after a critical', async () => {
    const { caster, lastLog } = await open(
      testOf(
        'sorcerer',
        'nord',
        17,
        { 3: { subclassId: 'spellsword' } },
        { knownSpells: known('heartbite') },
      ),
    );
    const result = await caster.cast('heartbite');
    expect(labels(result)).toEqual([
      expect.stringContaining('hit'),
      'Spellstrike: roll damage',
      'Spellstrike after a critical weapon hit: roll damage',
    ]);
    expect((await result!.followUps[1].run())!.total).toBe(2); // 2d8, all ones
    expect((await result!.followUps[2].run())!.total).toBe(4);
    expect(lastLog()).toContain('Heartbite damage: 4 (critical)');
  });

  it('Bound equipment takes its duration from the overcharge', async () => {
    const { caster, store } = await open(wizard(6, ['Conjuration', 'Illusion'], 'bound-dagger'));
    const result = await caster.cast('bound-dagger', true);
    expect(result!.problem).toBeUndefined();
    expect(store.state()!.effects[0]).toMatchObject({ target: 'bound', duration: '8 rounds' });
  });

  describe('healing spells', () => {
    const healing = ['balynas-soothing-balm', 'vitality', 'heal-companion'];
    const mage = (subclassId: string) => ({
      ...testOf('mage', 'high-elf', 3, { 3: { subclassId, choices: {} } }),
      knownSpells: known(...healing),
      resources: { health: 5, magicka: 50, fatigue: 5, hitDiceSpent: 0 },
    });

    it('offer their roll without any healing feature, and give the Health', async () => {
      const { caster, store, lastLog } = await open(mage('wizard'));
      const cast = await caster.cast('balynas-soothing-balm');
      expect(labels(cast)).toEqual(['Roll healing: 1d12']);
      const rolled = await cast!.followUps[0].run();
      expect(rolled!.total).toBe(1);
      expect(lastLog()).toBe('Balyna’s Soothing Balm healing: 1');
      await rolled!.followUps[0].run();
      expect(store.state()!.resources!.health).toBe(6);
    });

    it('Vitality gives temporary Health, which doesn’t stack', async () => {
      const { caster, store } = await open(mage('wizard'));
      const cast = await caster.cast('vitality');
      expect(labels(cast)).toEqual(['Roll temporary Health: 1d6']);
      const rolled = await cast!.followUps[0].run();
      expect(labels(rolled)).toEqual(['Take 1 temporary Health']);
      await rolled!.followUps[0].run();
      expect(store.state()!.tempHealth).toBe(1);
      expect((await rolled!.followUps[0].run())!.problem).toBe(true);
    });

    it('Heal Companion heals someone else; Healer’s Oath only adds to the roll', async () => {
      const { caster, store } = await open(mage('healer'));
      const wil = store.view()!.mods.willpower;
      const cast = await caster.cast('heal-companion');
      expect(cast!.followUps[0].label).toMatch(/^Roll healing: 2d6/);
      const rolled = await cast!.followUps[0].run();
      expect(rolled!.total).toBe(2 + wil);
      expect(rolled!.followUps).toEqual([]);
      const vitality = await caster.cast('vitality');
      expect(labels(vitality)).toEqual(['Roll temporary Health: 1d6']);
    });
  });

  it('Curing Touch and Saint’s Path cast too, and spend their own use', async () => {
    const pick = (tale: string): Partial<LevelEntry> => ({ tale });
    const healer = testOf(
      'mage',
      'high-elf',
      6,
      { 3: { subclassId: 'healer' } },
      { knownSpells: known('vivecs-tears'), resources: drained },
    );
    const first = await open(healer);
    const cured = await first.runner.use(first.feature('curing-touch'), {
      spellId: 'vivecs-tears',
    });
    expect(cured!.problem).toBeUndefined();
    expect(first.store.state()!.powerUses['feature:curing-touch']).toBe(1);
    expect(first.lastLog()).toContain('Curing Touch: no magicka; 0 of 1 left');
    TestBed.resetTestingModule();

    const bard = testOf(
      'bard',
      'high-elf',
      11,
      {
        3: pick('Pilgrim: Seven Graces'),
        6: pick('Pilgrim: Hospitality'),
        9: pick('Pilgrim: Road-Hardened'),
        11: pick("Pilgrim: Saint's Path"),
      },
      { knownSpells: known('rilms-cure'), resources: drained },
    );
    const second = await open(bard);
    const saint = second.feature('pilgrim-saints-path');
    const result = await second.runner.use(saint, { spellId: 'rilms-cure' });
    expect(result!.problem).toBeUndefined();
    expect(second.store.state()!.powerUses[saint.key]).toBe(1);
  });

  it('conditions refuse a free cast before the use is spent; a spell it doesn’t fit too', async () => {
    const silenced = {
      ...wizard(19, ['Destruction', 'Illusion'], 'gods-frost', 'firebite'),
      conditions: [{ id: 'silenced' as const, source: null, duration: null }],
    };
    const { caster, store, log } = await open(silenced);
    const key = 'feature:grand-working';
    expect((await caster.castFree('gods-frost', key))!.problem).toBe(true);
    expect((await caster.castFree('firebite', key))!.detail).toBe('Firebite has no free cast');
    expect(store.state()!.powerUses).toEqual({});
    expect(log.append).not.toHaveBeenCalled();
  });
});
