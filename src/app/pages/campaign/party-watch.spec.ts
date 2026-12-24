import { TestBed } from '@angular/core/testing';
import { CatalogEntry } from '../../rules/catalog';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
import { CharacterBackend } from '../../services/character-backend';
import { deriveSheet } from '../character-sheet/logic/derive';
import {
  fullCatalog,
  item,
  sheetData,
  stateOf,
  testWarrior,
} from '../character-sheet/logic/testing';
import { FakeSheetBackend, sheetProviders } from '../character-sheet/sheet-testing';
import { PartyCardModel } from './party-card-model';
import { PartyWatch, RETRY_DELAYS_MS } from './party-watch';

describe('PartyWatch when a read is refused', () => {
  const warrior = { ...testWarrior(), id: 'char-1' };
  const denied = { code: 'permission-denied' };
  let refusals: number;
  let reads: number;
  let watch: PartyWatch;
  const card = () => watch.party()[0]?.card;

  beforeEach(() => {
    vi.useFakeTimers();
    reads = 0;
    const fakes = sheetProviders();
    const backend = {
      watch: (_: string, next: (c: unknown) => void, error: (e: unknown) => void) => {
        reads++;
        if (refusals-- > 0) error(denied);
        else next(warrior);
        return () => {};
      },
      watchInventory: (_: string, next: (i: unknown[]) => void) => {
        next([]);
        return () => {};
      },
    };
    TestBed.configureTestingModule({
      providers: [
        PartyWatch,
        ...fakes.providers,
        { provide: CharacterBackend, useValue: backend },
      ],
    });
    watch = TestBed.inject(PartyWatch);
  });
  afterEach(() => vi.useRealTimers());

  const follow = () => watch.follow({ alice: { characterId: 'char-1', playerName: 'Alice' } });

  it('tries again, without a reload', async () => {
    refusals = 2;
    follow();
    expect(card()).toBe('loading');
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1]);
    expect(card()).toBeTypeOf('object');
    expect(reads).toBe(3);
  });

  it('gives up after the last try', async () => {
    refusals = 99;
    follow();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(card()).toBe('error');
    expect(reads).toBe(RETRY_DELAYS_MS.length + 1);
  });

  it('stops trying once the member is gone', async () => {
    refusals = 99;
    follow();
    watch.follow({});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads).toBe(1);
  });
});

describe('PartyWatch with Constant items', () => {
  const warrior = { ...testWarrior(), id: 'char-1' };
  const items = [
    { ...item('keening', { equipped: true }), id: 'k' },
    { ...item('fathasas-ring', { equipped: true }), id: 'r' },
  ];
  let backend: FakeSheetBackend;
  let watch: PartyWatch;
  let deliver: (entries: CatalogEntry[]) => void;
  let fail: (error: unknown) => void;
  const card = () => watch.party()[0].card;

  beforeEach(async () => {
    const fakes = sheetProviders();
    backend = fakes.backend;
    backend.items = items;
    backend.docs.set('char-1', warrior);
    const load = () =>
      new Promise<CatalogEntry[]>((resolve, reject) => {
        deliver = resolve;
        fail = reject;
      });
    TestBed.configureTestingModule({
      providers: [
        PartyWatch,
        ...fakes.providers,
        { provide: ArmoryCatalogService, useValue: { load } },
      ],
    });
    watch = TestBed.inject(PartyWatch);
    watch.follow({ alice: { characterId: 'char-1', playerName: 'Alice' } });
    await new Promise((r) => setTimeout(r));
  });

  it('waits for the items, then shows exactly the sheet’s numbers', async () => {
    expect(card()).toBe('loading');
    deliver([...fullCatalog.values()]);
    await vi.waitFor(() => expect(card()).toBeTypeOf('object'));
    const view = deriveSheet(warrior, stateOf(warrior), items, sheetData, fullCatalog);
    const shown = card() as PartyCardModel;
    expect(view.wornEnchantments).toHaveLength(2);
    expect(shown.ac).toBe(view.ac.total);
    for (const p of shown.pools) {
      expect([p.current, p.max]).toEqual([view.pools[p.pool].current, view.pools[p.pool].max]);
    }
    expect(shown.note).toBeUndefined();
  });

  it('says so when the item list fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fail(new Error('offline'));
    await vi.waitFor(() => expect(card()).toBeTypeOf('object'));
    expect((card() as PartyCardModel).note).toContain('without it');
    spy.mockRestore();
  });
});
