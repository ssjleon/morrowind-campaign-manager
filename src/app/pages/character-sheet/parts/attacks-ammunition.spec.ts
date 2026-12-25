import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InventoryItem } from '../../../models';
import { CharacterSheetPage } from '../character-sheet';
import { item, testWarrior } from '../logic/testing';
import { inventoryRows } from '../logic/items';
import { sheetProviders } from '../sheet-testing';
import { SheetStore } from '../sheet-store';
import { QuantityDialogService } from './quantity-dialog';

/** Bows, crossbows and thrown weapons on the sheet: what each button uses. */
describe('AttacksPanel, ammunition', () => {
  const pick = vi.fn(async (_: unknown): Promise<number | null> => null);
  let fakes: ReturnType<typeof sheetProviders>;
  let store: SheetStore;
  let el: HTMLElement;
  let stable: () => Promise<void>;

  const doc = (catalogId: string, id: string, more: Partial<InventoryItem> = {}) => ({
    ...item(catalogId, more),
    id,
  });
  async function open(items: ReturnType<typeof doc>[], more: object = {}) {
    fakes = sheetProviders();
    fakes.backend.docs.set('char-1', { ...testWarrior(), id: 'char-1', ...more } as never);
    fakes.backend.items = items;
    TestBed.resetTestingModule().configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: QuantityDialogService, useValue: { pick } },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    stable = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await stable();
    store = fixture.debugElement.injector.get(SheetStore);
    await store.loadFullCatalog();
    await stable();
    el = fixture.nativeElement;
  }
  beforeEach(() => {
    localStorage.clear();
    pick.mockReset();
  });

  const panel = () => el.querySelector('app-attacks-panel')!;
  const button = (label: RegExp, root: ParentNode = panel()) =>
    [...root.querySelectorAll('button')].find((b) =>
      label.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent}`),
    )!;
  async function press(label: RegExp, root?: ParentNode) {
    const found = button(label, root);
    if (!found) throw new Error(`No button ${label}`);
    found.click();
    await stable();
    await stable();
  }
  const result = () =>
    document.querySelector('.cdk-overlay-container') ?? document.createElement('div');
  const counts = (id: string) => {
    const d = store.items().find((i) => i.id === id);
    return d ? [d.quantity, d.shot ?? 0] : null;
  };
  const lines = () => fakes.log.entries().map((e) => e.text);
  const select = () => panel().querySelector<HTMLSelectElement>('.ammo select')!;
  async function choose(text: RegExp) {
    const option = [...select().options].find((o) => text.test(o.text))!;
    select().value = option.value;
    select().dispatchEvent(new Event('change'));
    await stable();
  }

  it('an attack uses one arrow, hit or miss; rolling damage never uses an ordinary one', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 3 }),
    ]);
    await press(/Long Bow attack/);
    expect(counts('a')).toEqual([2, 1]);
    expect(lines().some((t) => /shot 1 Iron Arrow with Long Bow \(2 left\)/.test(t))).toBe(true);
    await press(/Long Bow damage/);
    await press(/Long Bow damage/);
    expect(counts('a')).toEqual([2, 1]);
  });

  it('cancelling the roll’s choice uses nothing', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 3 }),
    ]);
    fakes.rollMode.ask.mockResolvedValue(null);
    await press(/Long Bow attack/);
    await press(/Power \(/);
    expect(counts('a')).toEqual([3, 0]);
    expect(fakes.backend.commitInventory).not.toHaveBeenCalled();
  });

  it('a power attack pays the fatigue and the arrow in one write', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 3 }),
    ]);
    const before = store.view()!.pools.fatigue.current;
    await press(/Power \(/);
    expect(fakes.backend.commitInventory).toHaveBeenCalledTimes(1);
    expect(counts('a')).toEqual([2, 1]);
    expect(store.view()!.pools.fatigue.current).toBe(before - 3);
  });

  it('refuses with none left, and says what to do without any arrows', async () => {
    await open([doc('long-bow', 'bow', { equipped: true }), doc('iron-arrow', 'a')]);
    await press(/Long Bow attack/);
    expect(counts('a')).toEqual([0, 1]);
    const asked = fakes.rollMode.ask.mock.calls.length;
    await press(/Long Bow attack/);
    expect(result().textContent).toContain('No Iron Arrow left');
    expect(fakes.rollMode.ask.mock.calls.length).toBe(asked);
    await open([doc('long-bow', 'bow', { equipped: true })]);
    expect(panel().textContent).toContain('No arrows: buy or add some in the Armory');
    await press(/Long Bow attack/);
    expect(result().textContent).toContain('No arrows picked');
  });

  it('a hit with an enchanted arrow takes the one already shot, not a second one', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('arrow-of-wasting-flame', 'f', { quantity: 3 }),
    ]);
    // Never picked for the player.
    expect(select().value).toBe('');
    await choose(/Wasting Flame/);
    for (let i = 0; i < 40 && !button(/Roll damage/, result()); i++) {
      store.items().find((x) => x.id === 'f')!.quantity = 3;
      delete store.items().find((x) => x.id === 'f')!.shot;
      await press(/Long Bow attack/);
    }
    expect(counts('f')).toEqual([2, 1]);
    await press(/Roll damage/, result());
    expect(counts('f')).toEqual([2, 0]);
    expect(lines().some((t) => t.startsWith('Arrow of Wasting Flame strike'))).toBe(true);
    // The Damage button on its own: one shot earlier, else a carried one.
    await press(/Long Bow damage/);
    expect(counts('f')).toEqual([1, 0]);
  });

  it('remembers the choice per weapon, and adds the ammunition’s bonus', async () => {
    const items = () => [
      doc('daedric-long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 3 }),
      doc('daedric-arrow', 'd', { quantity: 3 }),
      doc('corkbulb-arrow', 'c', { quantity: 3 }),
    ];
    await open(items());
    const str = store.view()!.attacks[0].damage.parts.find((p) => p.label === 'Str')?.value ?? 0;
    await choose(/Daedric Arrow, \+3 \(3\)/);
    expect(button(/Daedric Long Bow damage/).textContent).toContain(`1d8 + ${4 + 3 + str}`);
    await open(items());
    expect(select().selectedOptions[0].text).toContain('Daedric Arrow');
    await press(/Daedric Long Bow attack/);
    expect(counts('d')).toEqual([2, 1]);
    // Corkbulb always deals 1, a power attack too.
    await choose(/Corkbulb/);
    expect(button(/Daedric Long Bow damage/).textContent!.trim()).toBe('1');
    await press(/Daedric Long Bow damage/);
    expect(result().textContent).toContain('always deals 1 damage in all');
  });

  it('silver-grade ammunition makes a normal bow’s shot not a normal weapon', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 3 }),
      doc('silver-arrow', 's', { quantity: 3 }),
    ]);
    await choose(/Iron Arrow/);
    expect(panel().textContent).not.toContain('Not a normal weapon');
    await choose(/Silver Arrow/);
    expect(panel().textContent).toContain('Not a normal weapon: Silver Arrow (silver-grade)');
  });

  it('thrown weapons use one each, then the unequipped ones of the same kind', async () => {
    await open([
      doc('steel-dart', 'held', { equipped: true }),
      doc('steel-dart', 'pack', { quantity: 2 }),
    ]);
    expect(panel().textContent).toContain('3 left');
    await press(/Steel Dart attack/);
    await press(/Steel Dart attack/);
    expect([counts('held'), counts('pack')]).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(panel().textContent).toContain('1 left');
  });

  it('a bound longbow shoots real arrows', async () => {
    await open([doc('iron-arrow', 'a', { quantity: 2 })], {
      effects: [
        { id: 'b', target: 'bound', bound: 'longbow', source: 'Bound Longbow', duration: null },
      ],
    });
    await press(/Longbow attack/);
    expect(counts('a')).toEqual([1, 1]);
  });

  it('picks up what the player types, at most what was used', async () => {
    await open([
      doc('long-bow', 'bow', { equipped: true }),
      doc('iron-arrow', 'a', { quantity: 5, shot: 4 }),
    ]);
    pick.mockResolvedValue(3);
    await press(/Pick up Iron Arrow \(4\)/);
    expect(pick.mock.calls[0][0]).toMatchObject({ min: 0, max: 4 });
    expect(counts('a')).toEqual([8, 0]);
    expect(lines().at(-1)).toMatch(/picked up 3 of 4 Iron Arrow \(1 lost\)/);
    expect(button(/Pick up/)).toBeUndefined();
  });

  it('one row for used and unused arrows of a kind', async () => {
    await open([
      doc('iron-arrow', 'a', { quantity: 5, shot: 4 }),
      doc('iron-arrow', 'b', { quantity: 2 }),
    ]);
    const rows = inventoryRows(store.items(), store.catalog());
    expect(rows.map((r) => [r.quantity, r.shot])).toEqual([[7, 4]]);
  });
});
