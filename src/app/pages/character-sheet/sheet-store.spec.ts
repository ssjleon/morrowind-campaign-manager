import { TestBed } from '@angular/core/testing';
import { CharacterDoc, WithId } from '../../models';
import { RETRY_BASE_MS, SAVE_DEBOUNCE_MS } from './autosave';
import { castSpell, damagePool, takeLongRest, takeShortRest } from './logic/actions';
import { buy } from './logic/armory-actions';
import { item, testCharacter, testWarrior } from './logic/testing';
import { levelDownResult, levelUpResult } from './logic/level-wizard';
import { SheetStore } from './sheet-store';
import { FakeJournalBackend } from '../../campaigns/testing';
import { FakeSheetBackend, FakeCombatLog, sheetProviders } from './sheet-testing';

describe('SheetStore', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let store: SheetStore;
  let journal: FakeJournalBackend;

  beforeEach(() => {
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    journal = fakes.journal;
    TestBed.configureTestingModule({ providers: [SheetStore, ...fakes.providers] });
    store = TestBed.inject(SheetStore);
    backend.docs.set('char-1', testCharacter());
  });

  afterEach(() => vi.useRealTimers());

  describe('load', () => {
    it('loads an active character with its numbers and inventory', async () => {
      backend.items = [item('iron-dagger')];
      await store.load('char-1');
      expect(store.status()).toBe('ready');
      expect(store.view()!.pools.health.max).toBe(9);
      expect(store.items()).toHaveLength(1);
      expect(store.inventoryState()).toBe('ready');
    });

    it('sends drafts back to creation', async () => {
      const draft = {
        id: 'd',
        status: 'draft',
        ownerId: 'alice',
        campaignId: null,
      } as WithId<CharacterDoc>;
      backend.docs.set('d', draft);
      await store.load('d');
      expect(store.status()).toBe('draft');
    });

    it('treats missing, being-deleted and forbidden characters as not found', async () => {
      await store.load('nope');
      expect(store.status()).toBe('missing');

      backend.docs.set('gone', {
        ...testCharacter(),
        id: 'gone',
        status: 'deleting',
      } as WithId<CharacterDoc>);
      await store.load('gone');
      expect(store.status()).toBe('missing');

      backend.failGet = { code: 'permission-denied' };
      await store.load('char-1');
      expect(store.status()).toBe('missing');
    });

    it('shows an error when loading fails for another reason', async () => {
      backend.failGet = new Error('offline');
      await store.load('char-1');
      expect(store.status()).toBe('error');
    });
  });

  /**
   * The race and birthsign percentages were halved: the High Elf Mage with The Mage saved 48
   * magicka at his old maximum (16 x 3), and the new one is 32 (16 x 2).
   */
  describe('saved magicka above the maximum', () => {
    const OLD = { health: 5, magicka: 48, fatigue: 11, hitDiceSpent: 0 };
    const LOWERED = { ...OLD, magicka: 32 };
    const magicka = () => {
      const { current, max } = store.view()!.pools.magicka;
      return [current, max];
    };
    const page = {
      health: { method: 'average' as const, value: 5 },
      asi: null,
      subclassId: null,
      tale: null,
      choices: {},
    };

    beforeEach(async () => {
      vi.useFakeTimers();
      backend.docs.set('char-1', testCharacter({}, { resources: OLD, gold: 50 }));
      await store.load('char-1');
    });

    it('shows the maximum, and loading writes nothing', async () => {
      expect(magicka()).toEqual([32, 32]);
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS * 2);
      expect(backend.writes()).toEqual([]);
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('saves the lowered number with the next save, even only a note', async () => {
      store.setNotes('Met Caius.');
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
      expect(backend.savePlayState.mock.calls[0][1]).toMatchObject({
        notes: 'Met Caius.',
        resources: LOWERED,
      });
    });

    it('saves it with an inventory action too', async () => {
      const dagger = store.catalog().get('iron-dagger')!;
      const { gold } = store.state()!;
      expect(await store.commitInventory(buy(dagger, 1, gold, 'Nerevar'))).toBeNull();
      expect(backend.commitInventory.mock.calls[0][1].playState!.resources).toEqual(LOWERED);
    });

    it('casts from the maximum, and rests', () => {
      const firebite = store.view()!.spells.find((s) => s.spell.id === 'firebite')!;
      expect(store.apply(castSpell(store.state()!, store.view()!, firebite))).toBeNull();
      expect(magicka()).toEqual([27, 32]); // Firebite costs him 5
      expect(store.apply(takeShortRest(store.state()!, store.view()!, []))).toBeNull();
      expect(magicka()).toEqual([27, 32]);
      expect(store.apply(takeLongRest(store.state()!, store.view()!))).toBeNull();
      expect(magicka()).toEqual([32, 32]);
    });

    it('levels up and down', async () => {
      // Level 2, Int 14: 7 + 2 more in the base pool, (16 + 9) x 2 = 50.
      const up = levelUpResult(store.levelInput()!, [page]);
      if ('problem' in up) throw new Error(up.problem);
      expect(await store.changeLevel(up)).toBeNull();
      expect(magicka()).toEqual([50, 50]);
      const down = levelDownResult(store.levelInput()!, 1);
      if ('problem' in down) throw new Error(down.problem);
      expect(await store.changeLevel(down)).toBeNull();
      expect(magicka()).toEqual([32, 32]);
      expect(backend.saveLevel.mock.calls[1][1].playState.resources).toMatchObject({ magicka: 32 });
    });
  });

  describe('apply', () => {
    beforeEach(async () => {
      vi.useFakeTimers();
      await store.load('char-1');
    });

    it('changes the state, logs it and saves it after the debounce', async () => {
      const problem = store.apply(damagePool(store.state()!, store.view()!, 'health', 4));
      expect(problem).toBeNull();
      expect(store.view()!.pools.health.current).toBe(5);
      expect(store.hasUnsavedChanges()).toBe(true);
      expect(log.append).toHaveBeenCalledWith(
        expect.objectContaining({
          authorId: 'alice',
          characterId: 'char-1',
          kind: 'damage',
          text: 'Took 4 damage: Health 9 → 5',
        }),
      );
      expect(backend.savePlayState).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
      expect(backend.savePlayState).toHaveBeenCalledTimes(1);
      expect(backend.savePlayState.mock.calls[0][1].resources).toMatchObject({ health: 5 });
      expect(store.saveState()).toBe('saved');
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('returns the problem and changes nothing', () => {
      const before = store.state();
      expect(store.apply({ problem: 'Health is already full' })).toBe('Health is already full');
      expect(store.state()).toBe(before);
      expect(log.append).not.toHaveBeenCalled();
    });

    it('retries a failed save', async () => {
      backend.failSaves = 1;
      store.apply(damagePool(store.state()!, store.view()!, 'health', 1));
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
      expect(store.saveState()).toBe('error');
      await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
      expect(backend.savePlayState).toHaveBeenCalledTimes(2);
      expect(store.saveState()).toBe('saved');
    });

    it('saves notes without logging them', async () => {
      store.setNotes('Owes Caius a favour');
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
      expect(backend.savePlayState.mock.calls[0][1].notes).toBe('Owes Caius a favour');
      expect(log.append).not.toHaveBeenCalled();
    });
  });

  describe('items', () => {
    beforeEach(() => store.load('char-1'));

    it("refuses armor the class can't wear (a Mage and an iron cuirass)", async () => {
      backend.setItems([item('iron:cuirass')]);
      const problem = await store.setEquipped(store.items()[0], true);
      expect(problem).toBe("Your class can't wear Heavy armor");
      expect(backend.setEquipped).not.toHaveBeenCalled();
    });

    it('refuses to equip a second cuirass', async () => {
      backend.docs.set('char-2', { ...testWarrior(), id: 'char-2' });
      await store.load('char-2');
      backend.setItems([item('iron:cuirass', { equipped: true }), item('iron:cuirass')]);
      const problem = await store.setEquipped(store.items()[1], true);
      expect(problem).toBe('You already wear a cuirass');
      expect(backend.setEquipped).not.toHaveBeenCalled();
    });

    it('loads items.json when the inventory holds one of its items', async () => {
      expect(store.catalogState()).toBe('base');
      backend.setItems([item('bargain-restore-health', { quantity: 3 })]);
      await vi.waitFor(() => expect(store.catalogState()).toBe('full'));
      expect(store.catalog().get('bargain-restore-health')?.name).toBe('Bargain Restore Health');
    });

    it('writes an inventory action as one batch with its log entry', async () => {
      const potion = item('bargain-restore-health', { quantity: 3 });
      backend.setItems([potion]);
      const problem = await store.commitInventory({
        commit: {
          update: [{ id: potion.id, change: { quantity: 2 } }],
          log: {
            kind: 'item',
            text: 'Nerevar drank Bargain Restore Health',
            detail: null,
            flag: null,
          },
        },
      });
      expect(problem).toBeNull();
      expect(store.items()[0].quantity).toBe(2);
      const [, batch, written] = backend.commitInventory.mock.calls[0];
      expect(batch.playState).toBeUndefined();
      expect(written.path).toEqual(['characters', 'char-1', 'log']);
      expect(log.append).toHaveBeenCalledWith(
        expect.objectContaining({
          text: 'Nerevar drank Bargain Restore Health',
          authorId: 'alice',
        }),
      );
    });

    it('buying sends the new gold in the same batch', async () => {
      store.apply({
        state: { ...store.state()!, gold: 100 },
        log: { kind: 'gold', text: 'x', detail: null, flag: null },
      });
      const problem = await store.commitInventory({
        commit: {
          create: [
            {
              catalogId: 'iron-dagger',
              quantity: 1,
              equipped: false,
              acquiredBy: 'bought',
              pricePaid: 10,
              usesSpent: 0,
              charge: null,
              soul: null,
              customName: null,
              customEnchantment: null,
              brew: null,
            },
          ],
          gold: 90,
          log: { kind: 'item', text: 'bought', detail: null, flag: null },
        },
      });
      expect(problem).toBeNull();
      expect(store.state()!.gold).toBe(90);
      expect(backend.commitInventory.mock.calls[0][1].playState?.gold).toBe(90);
    });

    it('puts the gold back and says why when the batch fails', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      store.apply({
        state: { ...store.state()!, gold: 100 },
        log: { kind: 'gold', text: 'x', detail: null, flag: null },
      });
      backend.failCommit = { code: 'permission-denied', message: 'no' };
      const problem = await store.commitInventory({
        commit: { gold: 90, log: { kind: 'item', text: 'bought', detail: null, flag: null } },
      });
      expect(problem).toContain('permission denied');
      expect(store.state()!.gold).toBe(100);
      spy.mockRestore();
    });
  });

  describe('changeLevel', () => {
    beforeEach(() => store.load('char-1'));

    it('writes the level, the history and the journal entry in one batch', async () => {
      const result = levelUpResult(store.levelInput()!, [
        {
          health: { method: 'average', value: 5 },
          asi: null,
          subclassId: null,
          tale: null,
          choices: {},
        },
      ]);
      if ('problem' in result) throw new Error(result.problem);
      const before = store.view()!.pools.health.max;
      expect(await store.changeLevel(result)).toBeNull();
      expect(store.character()!.level).toBe(2);
      expect(store.view()!.hitDice.total).toBe(2);
      expect(store.view()!.pools.health.max).toBeGreaterThan(before);
      const [id, saved, written] = backend.saveLevel.mock.calls[0];
      expect(id).toBe('char-1');
      expect(saved.level).toBe(2);
      expect(Object.keys(saved.levelHistory)).toEqual(['2']);
      expect(written.path).toEqual(['characters', 'char-1', 'log']);
      expect(log.append).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'level', authorId: 'alice' }),
      );
      expect(log.append.mock.calls.at(-1)![0].text).toMatch(/reached level 2 \(Health \+\d+\)/);
      // Outside a campaign there is no party to tell.
      expect(journal.calls).toEqual([]);
    });

    it('tells the party Journal afterwards, and its failure never undoes the level', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      backend.docs.set('char-1', { ...backend.docs.get('char-1')!, campaignId: 'camp-1' } as never);
      await store.load('char-1');
      const saved: number[] = [];
      backend.saveLevel.mockImplementation(async (_id, s) => {
        expect(journal.calls).toHaveLength(saved.length ? 1 : 0);
        saved.push(s.level);
      });
      journal.failNext = Object.assign(new Error('no'), { code: 'permission-denied' });
      const page = {
        health: { method: 'average' as const, value: 5 },
        asi: null,
        subclassId: null,
        tale: null,
        choices: {},
      };
      const up = levelUpResult(store.levelInput()!, [page]);
      if ('problem' in up) throw new Error(up.problem);
      expect(await store.changeLevel(up)).toBeNull();
      await Promise.resolve();
      expect(journal.calls).toEqual(['levelReached(camp-1, char-1, 2)']);
      expect(store.character()!.level).toBe(2);
      expect(warn).toHaveBeenCalled();
      // Going down isn't posted.
      const down = levelDownResult(store.levelInput()!, 1);
      if ('problem' in down) throw new Error(down.problem);
      expect(await store.changeLevel(down)).toBeNull();
      expect(saved).toEqual([2, 1]);
      expect(journal.calls).toHaveLength(1);
      warn.mockRestore();
    });

    it('goes back to the old level and says why when the write fails', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.failLevel = { code: 'permission-denied', message: 'no' };
      const result = levelUpResult(store.levelInput()!, [
        {
          health: { method: 'average', value: 5 },
          asi: null,
          subclassId: null,
          tale: null,
          choices: {},
        },
      ]);
      if ('problem' in result) throw new Error(result.problem);
      const problem = await store.changeLevel(result);
      expect(problem).toContain("Couldn't change the level");
      expect(store.character()!.level).toBe(1);
      spy.mockRestore();
    });
  });
});
