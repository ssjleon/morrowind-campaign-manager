import { TestBed } from '@angular/core/testing';
import { buildCatalog } from '../../rules/catalog';
import { fromCatalogEntry } from '../../rules/custom-items';
import { formatDamage } from '../../rules/dice-expression';
import { isTwoHands } from '../../rules/two-hands';
import { BoundId, Character, WithId } from '../../models';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { removeEffect, setTwoHands, takeLongRest } from './logic/actions';
import { addGains } from './logic/spell-effects';
import {
  fullCatalog,
  historyTo,
  item,
  itemsData,
  sheetData,
  testWarrior,
} from './logic/testing';
import { SheetStore } from './sheet-store';
import { FakeSheetBackend, sheetProviders } from './sheet-testing';

/** Versatile weapons through the store: the switch, and everything that switches it back. */
describe('Versatile weapons', () => {
  let backend: FakeSheetBackend;
  let store: SheetStore;
  let ids = 0;
  const doc = (catalogId: string, id: string, equipped = false) => ({
    ...item(catalogId, { equipped }),
    id,
  });
  const entries = buildCatalog(sheetData.weapons, sheetData.armor, itemsData);

  async function open(
    items: ReturnType<typeof doc>[],
    who: WithId<Character> = testWarrior({ fightingStyle: 'Duelist' }),
  ) {
    const fakes = sheetProviders();
    backend = fakes.backend;
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        SheetStore,
        ...fakes.providers,
        {
          provide: ArmoryCatalogService,
          useValue: { load: async () => entries, items: async () => itemsData },
        },
      ],
    });
    store = TestBed.inject(SheetStore);
    backend.docs.set('char-1', { ...who, id: 'char-1' });
    backend.items = items;
    await store.load('char-1');
    await store.loadFullCatalog();
    return fakes;
  }
  const attack = (id: string) => store.view()!.attacks.find((a) => a.itemId === id)!;
  const die = (id: string) => formatDamage({ ...attack(id).damage, parts: [] });
  const set = (id: string, on: boolean) =>
    store.apply(setTwoHands(store.state()!, store.view()!, id, on, `e${++ids}`));
  const stored = () =>
    store
      .state()!
      .effects.filter(isTwoHands)
      .map((e) => e.itemId);
  const bound = (id: BoundId) => {
    const result = addGains(
      store.state()!,
      [{ kind: 'bound', bound: id, source: 'x', duration: null }],
      { roll: () => 1, newId: () => `b${++ids}` },
    );
    if ('problem' in result) throw new Error(result.problem);
    return store.apply({
      state: { ...store.state()!, effects: result.effects },
      log: { kind: 'cast', text: 'Cast', detail: null, flag: null },
    });
  };

  it('is off by default, rolls 1d10 in two hands and goes back', async () => {
    const { log } = await open([doc('iron-longsword', 'sword', true)]);
    expect(attack('sword').versatile).toEqual({ on: false, die: '1d10', problem: null });
    expect(die('sword')).toBe('1d8');
    expect(set('sword', true)).toBeNull();
    expect(die('sword')).toBe('1d10');
    // Still a one-handed weapon: the power attack costs 2.
    expect(attack('sword').powerAttack.cost).toBe(2);
    expect(attack('sword').weapon.hands).toBe(1);
    expect(set('sword', false)).toBeNull();
    expect(die('sword')).toBe('1d8');
    expect(stored()).toEqual([]);
    expect(log.append.mock.calls.map((c) => c[0].text)).toEqual([
      'Iron Longsword: now in two hands (1d10)',
      'Iron Longsword: now in one hand',
    ]);
  });

  it('every Versatile weapon has it, two-handed and other one-handed ones never', async () => {
    const all = [...fullCatalog.values()].filter((e) => e.weapon && e.category !== 'ammunition');
    const list = all.filter((e) => e.weapon!.versatileDie);
    expect(list.length).toBeGreaterThan(9);
    for (const e of list) {
      expect(e.weapon!.hands, e.id).toBe(1);
      expect(e.weapon!.properties.join(), e.id).toContain('Versatile');
    }
    for (const id of ['iron-claymore', 'iron-battle-axe', 'iron-dagger', 'short-bow']) {
      if (!fullCatalog.has(id)) continue;
      await open([doc(id, 'w', true)]);
      expect(attack('w').versatile, id).toBeNull();
      expect(set('w', true)).toBe("This weapon can't be used in two hands");
    }
  });

  it('a shield or a second weapon refuses it, with the reason', async () => {
    await open([doc('iron-longsword', 'sword', true), doc('iron-shield', 'shield', true)]);
    expect(set('sword', true)).toBe('Your other hand holds a shield');
    await open([doc('iron-longsword', 'sword', true), doc('iron-dagger', 'dagger', true)]);
    expect(set('sword', true)).toBe('Your other hand holds a second weapon');
    expect(die('sword')).toBe('1d8');
  });

  it.each([['iron-shield'], ['iron-dagger']])(
    'equipping %s switches it back in the same write, and it stays off afterwards',
    async (other) => {
      await open([doc('iron-longsword', 'sword', true), doc(other, 'other')]);
      set('sword', true);
      expect(await store.setEquipped(store.items()[1], true)).toBeNull();
      const [, batch, log] = backend.commitInventory.mock.calls[0];
      expect(batch.update).toEqual([{ id: 'other', change: { equipped: true } }]);
      expect(batch.playState!.effects).toEqual([]);
      expect(log.entry.text).toContain('; Iron Longsword is back in one hand');
      expect(die('sword')).toBe('1d8');
      expect(await store.setEquipped(store.items()[1], false)).toBeNull();
      expect(die('sword')).toBe('1d8');
      expect(attack('sword').versatile!.on).toBe(false);
    },
  );

  it('is remembered for each weapon until it is unequipped', async () => {
    await open([doc('iron-longsword', 'sword', true), doc('steel-longsword', 'steel')]);
    set('sword', true);
    expect(stored()).toEqual(['sword']);
    expect(await store.setEquipped(store.items()[0], false)).toBeNull();
    expect(stored()).toEqual([]);
    expect(await store.setEquipped(store.items()[0], true)).toBeNull();
    expect(attack('sword').versatile!.on).toBe(false);
  });

  it('Bound Longsword has the switch too; a bound shield switches it back; ending it clears it', async () => {
    await open([doc('iron-longsword', 'sword', true)]);
    set('sword', true);
    bound('longsword');
    const id = store.view()!.attacks[0].itemId;
    expect(id).toBe('bound:longsword:daedric-longsword');
    expect(attack(id).versatile!.on).toBe(false);
    expect(set(id, true)).toBeNull();
    expect(die(id)).toBe('1d10');
    bound('shield');
    expect(die(id)).toBe('1d8');
    expect(attack(id).versatile!.problem).toBe('Your other hand holds a shield');
    expect(stored()).toEqual([]);

    // Only set aside by a bound weapon: the real one keeps its choice.
    await open([doc('iron-longsword', 'sword', true)]);
    set('sword', true);
    bound('longsword');
    set('bound:longsword:daedric-longsword', true);
    expect(stored()).toHaveLength(2);
    store.apply(takeLongRest(store.state()!, store.view()!));
    expect(stored()).toEqual(['sword']);
    expect(die('sword')).toBe('1d10');
    // The other effects still end as before.
    const effect = store.state()!.effects.find(isTwoHands)!;
    store.apply(removeEffect(store.state()!, store.view()!, effect.id));
    expect(die('sword')).toBe('1d8');
  });

  describe('features about hands (Classes)', () => {
    const at = (level: number, specialty: string, fightingStyle: string) =>
      testWarrior({
        level,
        fightingStyle,
        levelHistory: historyTo(level, { 3: { subclassId: specialty } }),
      });

    it('Two-Handed: no reroll for a longsword in two hands, still for a claymore', async () => {
      await open(
        [doc('iron-longsword', 'sword', true)],
        testWarrior({ fightingStyle: 'Two-Handed' }),
      );
      set('sword', true);
      expect(attack('sword').damage.rerollLow).toBeUndefined();
      await open([doc('iron-claymore', 'big', true)], testWarrior({ fightingStyle: 'Two-Handed' }));
      expect(attack('big').damage.rerollLow).toBeDefined();
    });

    it('Duelist and Blade Discipline still count: the other hand holds no shield or weapon', async () => {
      await open([doc('iron-longsword', 'sword', true)], at(3, 'blademaster', 'Duelist'));
      const one = attack('sword');
      set('sword', true);
      const two = attack('sword');
      expect(two.damage.parts).toEqual(one.damage.parts);
      expect(two.damage.parts.some((p) => p.value === 2 && /Duelist/.test(p.label))).toBe(true);
      expect(two.critMin).toBe(one.critMin);
      expect(two.critMin).toBeLessThan(20);
    });
  });

  it('works for a weapon the DM made', async () => {
    const spells = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
    const custom = fromCatalogEntry(fullCatalog.get('iron-longsword')!, spells)!;
    await open([
      { ...doc('custom-item', 'made', true), custom: { ...custom, name: 'Oath' } } as never,
    ]);
    expect(set('made', true)).toBeNull();
    expect(die('made')).toBe('1d10');
    expect(attack('made').weapon.name).toBe('Oath');
  });
});
