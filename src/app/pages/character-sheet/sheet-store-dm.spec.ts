import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeCampaignBackend, testCampaign } from '../../campaigns/testing';
import { AuthService } from '../../core/auth.service';
import { CampaignBackend } from '../../services/campaign-backend';
import { damagePool } from './logic/actions';
import { fullCatalog, item, testCharacter } from './logic/testing';
import { LevelChange } from './logic/level-wizard';
import { add } from './logic/armory-actions';
import { READ_ONLY_PROBLEM, SheetStore } from './sheet-store';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

/** The campaign's DM viewing Alice's character (SheetStore DM mode). */
describe('SheetStore, DM read-only mode', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let campaigns: FakeCampaignBackend;
  let store: SheetStore;
  const member = () =>
    testCampaign({ members: { alice: { characterId: 'char-1', playerName: 'Alice' } } });

  beforeEach(() => {
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    campaigns = fakes.campaigns;
    TestBed.configureTestingModule({
      providers: [
        SheetStore,
        ...fakes.providers,
        { provide: AuthService, useValue: { user: signal({ uid: 'dm' }) } },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
      ],
    });
    store = TestBed.inject(SheetStore);
    backend.docs.set('char-1', testCharacter({}, { campaignId: 'camp-1' }));
    backend.items = [item('iron-dagger')];
    campaigns.add(member());
  });

  it('loads a party member read-only, with the banner details', async () => {
    await store.load('char-1', 'camp-1');
    expect(store.status()).toBe('ready');
    expect(store.readOnly()).toBe(true);
    expect(store.viewing()).toEqual({
      campaignId: 'camp-1',
      campaignName: 'The Red Year',
      playerName: 'Alice',
    });
    expect(store.view()!.pools.health.max).toBe(9);
    expect(store.items()).toHaveLength(1);
    // Live: the character is watched, not read once.
    expect(backend.watch).toHaveBeenCalledWith(
      'char-1',
      expect.any(Function),
      expect.any(Function),
    );
    expect(backend.get).not.toHaveBeenCalled();
  });

  it('updates live as the player plays', async () => {
    await store.load('char-1', 'camp-1');
    const doc = backend.docs.get('char-1')!;
    backend.setDoc({ ...doc, resources: { health: 3, magicka: null, fatigue: null } } as never);
    expect(store.view()!.pools.health.current).toBe(3);
    backend.setItems([]);
    expect(store.items()).toHaveLength(0);
  });

  it('shows the maximum when the saved magicka is above it', async () => {
    const doc = backend.docs.get('char-1')!;
    // Saved at the old maximum of a High Elf with The Mage (48); it is 32 now.
    const resources = { health: 9, magicka: 48, fatigue: 11, hitDiceSpent: 0 };
    backend.docs.set('char-1', { ...doc, resources } as never);
    await store.load('char-1', 'camp-1');
    expect(store.view()!.pools.magicka).toMatchObject({ current: 32, max: 32 });
    expect(backend.writes()).toEqual([]);
  });

  it('refuses every write and writes nothing', async () => {
    vi.useFakeTimers();
    try {
      await store.load('char-1', 'camp-1');
      const state = store.state()!;
      const view = store.view()!;
      expect(store.apply(damagePool(state, view, 'health', 4))).toBe(READ_ONLY_PROBLEM);
      store.setNotes('The DM was here');
      expect(store.state()!.notes).toBe(state.notes);
      await store.writeLog({ kind: 'roll', text: 'x', detail: null, flag: null });
      expect(await store.setEquipped(store.items()[0], true)).toBe(READ_ONLY_PROBLEM);
      expect(await store.commitInventory(add(fullCatalog.get('iron-dagger')!, 1, 'Manami'))).toBe(
        READ_ONLY_PROBLEM,
      );
      expect(await store.changeLevel({ level: 2 } as LevelChange)).toBe(READ_ONLY_PROBLEM);
      expect(await store.longRestCharges()).toBe(READ_ONLY_PROBLEM);
      await expect(store.log().append({} as never)).rejects.toThrow(READ_ONLY_PROBLEM);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(store.hasUnsavedChanges()).toBe(false);
      expect(store.saveState()).not.toBe('saving');
      expect(backend.writes()).toEqual([]);
      expect(log.append).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('loses access at once when the character leaves the campaign', async () => {
    await store.load('char-1', 'camp-1');
    const doc = backend.docs.get('char-1')!;
    backend.setDoc({ ...doc, campaignId: null } as never);
    expect(store.status()).toBe('notYours');
    expect(store.character()).toBeNull();
    expect(backend.watchers('char-1')).toBe(0);
  });

  it('loses access when removed from the members, or when the rules deny it', async () => {
    await store.load('char-1', 'camp-1');
    campaigns.add(testCampaign({ members: {} }));
    expect(store.status()).toBe('notYours');

    await store.load('char-1', 'camp-1');
    expect(store.status()).toBe('notYours');
    campaigns.add(member());
    await store.load('char-1', 'camp-1');
    expect(store.status()).toBe('ready');
    backend.failWatch('char-1', { code: 'permission-denied' });
    expect(store.status()).toBe('notYours');
  });

  it("refuses another campaign's character, and a campaign the user doesn't run", async () => {
    campaigns.add(testCampaign({ id: 'camp-2', members: {} }));
    await store.load('char-1', 'camp-2');
    expect(store.status()).toBe('notYours');

    campaigns.add({ ...member(), dmId: 'someone-else' });
    await store.load('char-1', 'camp-1');
    expect(store.status()).toBe('notYours');
  });

  it('says missing when the character is gone', async () => {
    await store.load('nope', 'camp-1');
    expect(store.status()).toBe('missing');
  });
});
