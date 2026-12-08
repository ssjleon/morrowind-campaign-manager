import { TestBed } from '@angular/core/testing';
import { CharacterDoc, WithId } from '../../models';
import { RETRY_BASE_MS, SAVE_DEBOUNCE_MS } from './autosave';
import { damagePool } from './logic/actions';
import { item, testCharacter } from './logic/testing';
import { SheetStore } from './sheet-store';
import { FakeSheetBackend, FakeCombatLog, sheetProviders } from './sheet-testing';

describe('SheetStore', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let store: SheetStore;

  beforeEach(() => {
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    TestBed.configureTestingModule({ providers: [SheetStore, ...fakes.providers] });
    store = TestBed.inject(SheetStore);
    backend.docs.set('char-1', testCharacter());
  });

  afterEach(() => vi.useRealTimers());

  describe('load', () => {
    it('loads an active character with its numbers and inventory', async () => {
      backend.items = [
        item({ kind: 'weapon', weaponId: 'iron-dagger', quantity: 1, equipped: false }),
      ];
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

    it('refuses to equip a second cuirass', async () => {
      backend.setItems([
        item({ kind: 'armor', armorSetId: 'iron', slot: 'cuirass', equipped: true }),
        item({ kind: 'armor', armorSetId: 'iron', slot: 'cuirass', equipped: false }),
      ]);
      const problem = await store.setEquipped(store.items()[1], true);
      expect(problem).toBe('You already wear a cuirass');
      expect(backend.setEquipped).not.toHaveBeenCalled();
    });

    it('drops part of a stack and logs it', async () => {
      backend.setItems([item({ kind: 'misc', name: 'Bread', weight: 0.5, quantity: 3 })]);
      expect(await store.drop(store.items()[0], 2)).toBeNull();
      expect(backend.dropItem).toHaveBeenCalledWith('char-1', store.items()[0].id, 1);
      expect(log.append).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'Dropped 2 × Bread' }),
      );
    });
  });
});
