import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth.service';
import { CharacterDoc, DraftToSave, NewCharacter, WithId } from '../../models';
import { CharacterBackend } from '../../services/character-backend';
import { DraftStore, RETRY_BASE_MS, SAVE_DEBOUNCE_MS, SLOW_SAVE_MS } from './draft-store';
import { buildCharacter } from './logic/finish';
import { completeChoices, testData } from './logic/testing';

/** A promise the test settles by hand, to hold a save "in flight". */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Stands in for Firestore: keeps documents in a Map. */
class FakeCharacterBackend {
  readonly docs = new Map<string, WithId<CharacterDoc>>();
  /** When set, the next saveDraft returns this promise instead of succeeding at once. */
  nextSave: Promise<void> | null = null;
  private ids = 0;

  readonly newId = vi.fn(async () => `char-${++this.ids}`);
  readonly saveDraft = vi.fn(async (id: string, draft: DraftToSave) => {
    const pending = this.nextSave;
    this.nextSave = null;
    if (pending) await pending;
    this.docs.set(id, { ...draft, id, updatedAt: new Date() });
  });
  readonly saveNewCharacter = vi.fn(async (id: string, character: NewCharacter) => {
    this.docs.set(id, { ...character, id, createdAt: new Date(), updatedAt: new Date() });
  });
  readonly get = vi.fn(async (id: string) => this.docs.get(id) ?? null);
}

describe('DraftStore', () => {
  let backend: FakeCharacterBackend;
  let store: DraftStore;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = new FakeCharacterBackend();
    TestBed.configureTestingModule({
      providers: [
        DraftStore,
        { provide: CharacterBackend, useValue: backend },
        { provide: AuthService, useValue: { user: signal({ uid: 'alice-uid' }) } },
      ],
    });
    store = TestBed.inject(DraftStore);
  });

  afterEach(() => vi.useRealTimers());

  /** Lets the debounce run out and the (fake) save finish. */
  const settle = (ms = SAVE_DEBOUNCE_MS) => vi.advanceTimersByTimeAsync(ms);

  describe('before the first Next', () => {
    it('keeps changes in memory and never saves', async () => {
      store.patch({ raceId: 'nord' });
      await settle(5 * SAVE_DEBOUNCE_MS);
      expect(store.choices().raceId).toBe('nord');
      expect(backend.saveDraft).not.toHaveBeenCalled();
      expect(store.saveState()).toBe('idle');
    });

    it('warns about leaving only once something was chosen', () => {
      expect(store.hasUnsavedChanges()).toBe(false);
      store.patch({ raceId: 'nord' });
      expect(store.hasUnsavedChanges()).toBe(true);
    });
  });

  describe('start (first Next)', () => {
    it('creates the draft with the choices so far, owner and status', async () => {
      store.patch({ raceId: 'nord', sex: 'female', currentStep: 'class' });
      const id = await store.start();
      await settle(0);
      expect(id).toBe('char-1');
      expect(store.id()).toBe('char-1');
      expect(backend.saveDraft).toHaveBeenCalledTimes(1);
      expect(backend.docs.get('char-1')).toMatchObject({
        status: 'draft',
        ownerId: 'alice-uid',
        campaignId: null,
        raceId: 'nord',
        sex: 'female',
        currentStep: 'class',
      });
      expect(store.saveState()).toBe('saved');
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('returns the same id when called again', async () => {
      await store.start();
      expect(await store.start()).toBe('char-1');
      expect(backend.newId).toHaveBeenCalledTimes(1);
    });
  });

  describe('autosave', () => {
    beforeEach(async () => {
      await store.start();
      await settle(0);
      backend.saveDraft.mockClear();
    });

    it('saves 1 s after the last change, once for a burst of changes', async () => {
      store.patch({ name: 'F' });
      await settle(SAVE_DEBOUNCE_MS / 2);
      store.patch({ name: 'Fa' });
      await settle(SAVE_DEBOUNCE_MS / 2);
      store.patch({ name: 'Far' });
      expect(store.hasUnsavedChanges()).toBe(true);
      expect(backend.saveDraft).not.toHaveBeenCalled();

      await settle();
      expect(backend.saveDraft).toHaveBeenCalledTimes(1);
      expect(backend.docs.get('char-1')?.name).toBe('Far');
      expect(store.saveState()).toBe('saved');
    });

    it('shows saving while the write runs', async () => {
      const write = deferred();
      backend.nextSave = write.promise;
      store.patch({ name: 'Vivec' });
      await settle();
      expect(store.saveState()).toBe('saving');
      expect(store.hasUnsavedChanges()).toBe(true);
      write.resolve();
      await settle(0);
      expect(store.saveState()).toBe('saved');
    });

    it('runs one save at a time and then sends the latest choices', async () => {
      const write = deferred();
      backend.nextSave = write.promise;
      store.patch({ name: 'A' });
      await settle();
      store.patch({ name: 'AB' });
      await settle();
      expect(backend.saveDraft).toHaveBeenCalledTimes(1);

      write.resolve();
      await settle(0);
      expect(backend.saveDraft).toHaveBeenCalledTimes(2);
      expect(backend.docs.get('char-1')?.name).toBe('AB');
    });

    it('retries a failed save with growing delays, sending the latest state', async () => {
      backend.saveDraft.mockRejectedValueOnce(new Error('unavailable'));
      backend.saveDraft.mockRejectedValueOnce(new Error('unavailable'));
      store.patch({ name: 'Retry' });
      await settle();
      expect(store.saveState()).toBe('error');
      expect(store.hasUnsavedChanges()).toBe(true);

      store.patch({ name: 'Retry me' }); // the next attempt sends this
      await settle(); // 2nd attempt (debounce), fails again
      expect(backend.saveDraft).toHaveBeenCalledTimes(2);
      await settle(RETRY_BASE_MS * 2 - 1);
      expect(backend.saveDraft).toHaveBeenCalledTimes(2);
      await settle(1); // 3rd attempt after 4 s
      expect(backend.saveDraft).toHaveBeenCalledTimes(3);
      expect(backend.docs.get('char-1')?.name).toBe('Retry me');
      expect(store.saveState()).toBe('saved');
    });

    it('reports a save that hangs (offline) as an error without sending it again', async () => {
      const write = deferred();
      backend.nextSave = write.promise;
      store.patch({ name: 'Offline' });
      await settle();
      await settle(SLOW_SAVE_MS);
      expect(store.saveState()).toBe('error');
      expect(backend.saveDraft).toHaveBeenCalledTimes(1);

      write.resolve(); // back online: the SDK delivers the queued write
      await settle(0);
      expect(store.saveState()).toBe('saved');
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('flush() saves without waiting for the debounce', async () => {
      store.patch({ name: 'Now' });
      await store.flush();
      expect(backend.docs.get('char-1')?.name).toBe('Now');
    });
  });

  describe('load (resume a draft)', () => {
    it('restores every choice and the saved step', async () => {
      const saved = completeChoices({ currentStep: 'skills', furthestStep: 'spells' });
      backend.docs.set('d1', {
        ...saved,
        id: 'd1',
        status: 'draft',
        ownerId: 'alice-uid',
        campaignId: null,
        updatedAt: new Date(),
      });
      expect(await store.load('d1')).toBe('draft');
      expect(store.choices()).toEqual(saved);
      expect(store.id()).toBe('d1');
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('fills in fields an older draft is missing', async () => {
      backend.docs.set('old', {
        id: 'old',
        status: 'draft',
        ownerId: 'alice-uid',
        raceId: 'orc',
      } as unknown as WithId<CharacterDoc>);
      await store.load('old');
      expect(store.choices().raceId).toBe('orc');
      expect(store.choices().chosenSkillProficiencies).toEqual([]);
      expect(store.choices().currentStep).toBe('race');
    });

    it('keeps the rolled pool, so reopening gives no free reroll', async () => {
      const pool = [{ dice: [1, 6, 6, 6], dropped: 0 }];
      backend.docs.set('p', {
        ...completeChoices({ attributePool: pool }),
        id: 'p',
        status: 'draft',
        ownerId: 'alice-uid',
        campaignId: null,
        updatedAt: null,
      });
      await store.load('p');
      expect(store.choices().attributePool).toEqual(pool);
    });

    it('says when the character is already finished, or missing', async () => {
      backend.docs.set('done', {
        ...buildCharacter(completeChoices(), 'alice-uid', testData),
        id: 'done',
        createdAt: null,
        updatedAt: null,
      });
      expect(await store.load('done')).toBe('active');
      expect(await store.load('nope')).toBe('missing');
    });

    it('treats permission-denied (someone else’s character) as missing', async () => {
      backend.get.mockRejectedValueOnce({ code: 'permission-denied' });
      expect(await store.load('theirs')).toBe('missing');
    });

    it('passes other errors on, for Retry', async () => {
      backend.get.mockRejectedValueOnce({ code: 'unavailable' });
      await expect(store.load('x')).rejects.toEqual({ code: 'unavailable' });
    });
  });

  describe('finish', () => {
    const character = () => buildCharacter(completeChoices(), 'alice-uid', testData);

    it('replaces the draft with the active character', async () => {
      store.patch(completeChoices());
      await store.start();
      await settle(0);
      await store.finish(character());
      expect(backend.docs.get('char-1')).toMatchObject({ status: 'active', level: 1, gold: 0 });
      expect(backend.docs.get('char-1')).not.toHaveProperty('attributePool');
      expect(store.hasUnsavedChanges()).toBe(false);
    });

    it('waits for a running draft save, then never saves the draft again', async () => {
      await store.start();
      await settle(0);
      const write = deferred();
      backend.nextSave = write.promise;
      store.patch({ name: 'Late' });
      await settle();

      const finishing = store.finish(character());
      store.patch({ name: 'Even later' });
      write.resolve();
      await finishing;
      await settle(RETRY_BASE_MS * 10);

      expect(backend.docs.get('char-1')?.status).toBe('active');
      expect(backend.saveDraft).toHaveBeenCalledTimes(2); // start + "Late"
    });

    it('keeps the draft and reports the error when the final write fails', async () => {
      await store.start();
      await settle(0);
      backend.saveNewCharacter.mockRejectedValueOnce(new Error('offline'));
      await expect(store.finish(character())).rejects.toThrow('offline');
      expect(store.saveState()).toBe('error');
      expect(backend.docs.get('char-1')?.status).toBe('draft');
      expect(store.hasUnsavedChanges()).toBe(true);
    });

    it('gives the specific reason and logs the real error', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await store.start();
      await settle(0);
      backend.saveNewCharacter.mockRejectedValueOnce({ code: 'permission-denied', message: 'no' });
      await expect(store.finish(character())).rejects.toBeDefined();
      expect(store.saveError()).toContain('permission denied');
      expect(spy.mock.calls[0][0]).toContain('permission-denied: no');
      spy.mockRestore();
    });

    it('stops waiting after 15 s, so "Creating…" can end', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await store.start();
      await settle(0);
      backend.saveNewCharacter.mockReturnValueOnce(new Promise(() => {}));
      const finishing = store.finish(character());
      const check = expect(finishing).rejects.toMatchObject({ code: 'timeout' });
      await vi.advanceTimersByTimeAsync(15_000);
      await check;
      expect(store.saveError()).toContain("didn't answer");
      vi.mocked(console.error).mockRestore();
    });

    it('counts a failed write as done when the character is active after all', async () => {
      await store.start();
      await settle(0);
      backend.saveNewCharacter.mockImplementationOnce(async (id, c) => {
        backend.docs.set(id, { ...c, id, createdAt: new Date(), updatedAt: new Date() });
        throw { code: 'unavailable' };
      });
      await expect(store.finish(character())).resolves.toBeUndefined();
      expect(store.hasUnsavedChanges()).toBe(false);
    });
  });
});
