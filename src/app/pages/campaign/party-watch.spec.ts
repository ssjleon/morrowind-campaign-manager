import { TestBed } from '@angular/core/testing';
import { CatalogEntry } from '../../rules/catalog';
import { ArmoryCatalogService } from '../../services/armory-catalog.service';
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
import { PartyWatch } from './party-watch';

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
