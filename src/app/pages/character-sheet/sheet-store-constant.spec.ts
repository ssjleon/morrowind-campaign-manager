import { TestBed } from '@angular/core/testing';
import { buildCatalog, CatalogEntry } from '../../rules/catalog';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { addEffect, changeGold, damagePool, removeEffect, takeLongRest } from './logic/actions';
import { fullCatalog, item, itemsData, sheetData, testWarrior } from './logic/testing';
import { levelUpResult } from './logic/level-wizard';
import { EQUIPMENT_LOADING, SheetStore } from './sheet-store';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

/** Constant items through the store: maximums, the loading guard. */
describe('SheetStore, Constant items', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let store: SheetStore;
  let deliver: (entries: CatalogEntry[]) => void;
  let fail: (error: unknown) => void;
  const entries = buildCatalog(sheetData.weapons, sheetData.armor, itemsData);
  const load = vi.fn(
    () =>
      new Promise<CatalogEntry[]>((resolve, reject) => {
        deliver = resolve;
        fail = reject;
      }),
  );
  const belt = (equipped: boolean) => ({ ...item('maras-skirt', { equipped }), id: 'skirt' });
  const sword = (equipped: boolean) => ({ ...item('iron-longsword', { equipped }), id: 'sword' });
  const health = () => store.view()!.pools.health;
  const texts = () => log.append.mock.calls.map((c) => c[0].text);

  beforeEach(async () => {
    load.mockClear();
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    TestBed.configureTestingModule({
      providers: [
        SheetStore,
        ...fakes.providers,
        { provide: ArmoryCatalogService, useValue: { load, items: async () => itemsData } },
      ],
    });
    store = TestBed.inject(SheetStore);
    backend.docs.set('char-1', { ...testWarrior(), id: 'char-1' });
    expect(fullCatalog.has('maras-skirt')).toBe(true);
  });

  async function open(items: ReturnType<typeof item>[]) {
    backend.items = items;
    await store.load('char-1');
  }
  async function loaded(items: ReturnType<typeof item>[]) {
    await open(items);
    deliver(entries);
    await vi.waitFor(() => expect(store.catalogState()).toBe('full'));
  }

  describe('maximums', () => {
    it('a saved value above the maximum is lowered only once the worn items are known', async () => {
      await open([belt(false)]);
      const max = health().max;
      const saved = { health: max + 50, magicka: 1, fatigue: 1, hitDiceSpent: 0 };
      backend.docs.set('char-1', { ...testWarrior({ resources: saved }), id: 'char-1' });
      backend.items = [belt(true)];
      await store.load('char-1');
      store.catalogEntries.set(buildCatalog(sheetData.weapons, sheetData.armor, null));
      expect(store.equipmentState()).toBe('loading');
      expect(store.state()!.resources!.health).toBe(max + 50);
      deliver(entries);
      await vi.waitFor(() => expect(store.equipmentState()).toBe('ready'));
      // Mara's Skirt: +3.
      expect(store.state()!.resources).toEqual({ ...saved, health: max + 3 });
    });

    it('putting it on raises the maximum in one batch, without healing; taking it off undoes it', async () => {
      await loaded([belt(false)]);
      const max = health().max;
      expect(await store.setEquipped(store.items()[0], true)).toBeNull();
      expect(health()).toMatchObject({ current: max, max: max + 3 });
      const [, batch] = backend.commitInventory.mock.calls[0];
      expect(batch.update).toEqual([{ id: 'skirt', change: { equipped: true } }]);
      expect(batch.playState!.resources!.health).toBe(max);
      expect(texts().at(-1)).toMatch(/equipped Mara's Skirt; maximum Health \d+ → \d+$/);

      expect(await store.setEquipped(store.items()[0], false)).toBeNull();
      expect(health()).toMatchObject({ current: max, max });
      expect(store.state()!.resources).toBeNull();
      expect(backend.setEquipped).not.toHaveBeenCalled();
    });

    it('an item without a maximum is still written alone and not logged', async () => {
      await loaded([sword(false), belt(false)]);
      expect(await store.setEquipped(store.items()[0], true)).toBeNull();
      expect(backend.setEquipped).toHaveBeenCalledOnce();
      expect(backend.commitInventory).not.toHaveBeenCalled();
      expect(log.append).not.toHaveBeenCalled();
    });

    it('dropping it lowers the current value too, and a failed write gives it back', async () => {
      await loaded([belt(true)]);
      const max = health().max;
      const drop = {
        commit: {
          remove: ['skirt'],
          log: { kind: 'item' as const, text: 'dropped', detail: null, flag: null },
        },
      };
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.failCommit = { code: 'permission-denied', message: 'no' };
      expect(await store.commitInventory(drop)).toContain('permission denied');
      expect(health()).toMatchObject({ current: max, max });
      spy.mockRestore();
      expect(await store.commitInventory(drop)).toBeNull();
      expect(health()).toMatchObject({ current: max - 3, max: max - 3 });
    });

    it('a bound spell that sets it aside: no healing when it comes back, a full long rest', async () => {
      const mail = { ...item('helm-of-oreyn-bearclaw', { equipped: true }), id: 'helm' };
      await loaded([mail]);
      const max = health().max;
      const bound = {
        id: 'b',
        source: 'Bound Armor',
        target: 'bound' as const,
        bound: 'armor' as const,
        duration: null,
      };
      const cast = () =>
        store.apply({
          state: { ...store.state()!, effects: [bound] },
          log: { kind: 'cast', text: 'cast', detail: null, flag: null },
        });
      expect(cast()).toBeNull();
      const low = health().max;
      expect(low).toBeLessThan(max);
      expect(texts().at(-1)).toContain('maximum Health');
      store.apply(removeEffect(store.state()!, store.view()!, 'b'));
      expect(health()).toMatchObject({ current: low, max });

      cast();
      store.apply(takeLongRest(store.state()!, store.view()!));
      expect(health()).toMatchObject({ current: max, max });
    });
  });

  describe('while the equipment is loading', () => {
    it('refuses only what changes equipment or current values', async () => {
      await open([belt(true), sword(false)]);
      expect(store.equipmentState()).toBe('loading');
      const hit = () => store.apply(damagePool(store.state()!, store.view()!, 'health', 4));
      expect(hit()).toBe(EQUIPMENT_LOADING);
      expect(await store.setEquipped(store.items()[1], true)).toBe(EQUIPMENT_LOADING);
      const level = levelUpResult(store.levelInput()!, [
        {
          health: { method: 'average', value: 7 },
          asi: null,
          subclassId: null,
          tale: null,
          choices: {},
        },
      ]);
      if ('problem' in level) throw new Error(level.problem);
      expect(await store.changeLevel(level)).toBe(EQUIPMENT_LOADING);
      expect(store.state()!.resources).toBeNull();
      expect(backend.setEquipped).not.toHaveBeenCalled();
      expect(backend.saveLevel).not.toHaveBeenCalled();

      // The rest works: gold, notes, the Journal, effects that leave the pools alone.
      expect(store.apply(changeGold(store.state()!, 5))).toBeNull();
      store.setNotes('hello');
      expect(store.state()!.notes).toBe('hello');
      await store.writeLog({ kind: 'roll', text: 'a roll', detail: null, flag: null });
      expect(texts()).toContain('a roll');
      expect(
        store.apply(
          addEffect(store.state()!, store.view()!, {
            id: 'f',
            target: 'agility',
            amount: 2,
            source: 'Potion',
          }),
        ),
      ).toBeNull();

      deliver(entries);
      await vi.waitFor(() => expect(store.equipmentState()).toBe('ready'));
      expect(hit()).toBeNull();
      expect(health().current).toBe(health().max - 4);
    });

    it('never lowers a stored value to a maximum that misses an item', async () => {
      const full = testWarrior();
      const max = 100;
      backend.docs.set('char-1', {
        ...full,
        id: 'char-1',
        resources: { health: max, magicka: 1, fatigue: 1, hitDiceSpent: 0 },
      });
      await open([belt(true)]);
      store.apply(changeGold(store.state()!, 5));
      expect(store.state()!.resources!.health).toBe(max);
    });

    it('nobody without such an item worn waits, and items.json isn’t loaded for plain gear', async () => {
      await open([sword(true)]);
      expect(store.equipmentState()).toBe('ready');
      expect(load).not.toHaveBeenCalled();
      // A potion in the pack loads the list, but changes no maximum.
      backend.setItems([sword(true), item('bargain-restore-health')]);
      expect(load).toHaveBeenCalledOnce();
      expect(store.equipmentState()).toBe('ready');
      expect(store.apply(damagePool(store.state()!, store.view()!, 'health', 1))).toBeNull();
    });

    it('a failed download says why, and Retry fixes it', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await open([belt(true)]);
      fail({ status: 503 });
      await vi.waitFor(() => expect(store.equipmentState()).toBe('error'));
      expect(store.equipmentProblem()).toBe(
        "Your equipment couldn't be loaded: the item list failed (HTTP 503)",
      );
      store.retryEquipment();
      expect(store.equipmentState()).toBe('loading');
      deliver(entries);
      await vi.waitFor(() => expect(store.equipmentState()).toBe('ready'));
      expect(health().items).toEqual([{ label: "Mara's Skirt", value: 3 }]);
      spy.mockRestore();
    });
  });
});
