import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import itemsJson from '../../../../../public/data/items.json';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { CharacterSheetPage } from '../character-sheet';
import { item, testCharacter } from '../logic/testing';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from '../sheet-testing';

/** The Armory and Inventory tabs on the whole sheet, with the fake backend. */
describe('Armory and inventory', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;

  function setup(gold = 20) {
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    backend.docs.set('char-1', testCharacter({ name: 'Manami' }, { gold }));
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
  }

  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;

  async function openTab(name: 'Armory' | 'Inventory') {
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const tab = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (t) => t.textContent!.trim() === name,
    )!;
    tab.click();
    await fixture.whenStable();
    return { fixture, el };
  }

  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  /** Types a number in the quantity picker and confirms it. */
  async function pick(
    fixture: { whenStable(): Promise<unknown> },
    count: number,
    confirm: string,
  ) {
    await fixture.whenStable();
    const dialog = document.querySelector('app-quantity-dialog')!;
    type(dialog.querySelector('input')!, String(count));
    await fixture.whenStable();
    button(dialog, confirm).click();
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
  }

  async function search(
    fixture: { whenStable(): Promise<unknown> },
    el: HTMLElement,
    text: string,
  ) {
    type(el.querySelector<HTMLInputElement>('app-armory-tab input[type="search"]')!, text);
    await fixture.whenStable();
  }

  it('searches by name as you type and counts the results', async () => {
    setup();
    const { fixture, el } = await openTab('Armory');
    const armory = el.querySelector('app-armory-tab')!;
    expect(armory.textContent).toContain('results');
    await search(fixture, el, 'bargain restore health');
    expect(armory.querySelector('.count')!.textContent!.trim()).toBe('1 result');
    expect(armory.querySelector('.results')!.textContent).toContain('Bargain Restore Health');
  });

  it("keeps effects the character doesn't know hidden, also from the effect search", async () => {
    setup();
    const { fixture, el } = await openTab('Armory');
    const armory = el.querySelector('app-armory-tab')!;
    const entry = itemsJson.items.find(
      (i) => i.category === 'ingredient' && i.name === 'Hackle-Lo Leaf',
    ) as unknown as { effects: string[] };
    await search(fixture, el, 'hackle-lo leaf');
    armory.querySelector<HTMLButtonElement>('.results .row')!.click();
    await fixture.whenStable();
    const shown = armory.querySelector('.results')!.textContent!;
    expect(shown).toContain(entry.effects[0]);
    expect(shown).toContain('???');
    for (const hidden of entry.effects.slice(2)) expect(shown).not.toContain(hidden);
    type(armory.querySelector<HTMLInputElement>('app-effect-search input')!, entry.effects[2]);
    await fixture.whenStable();
    expect(armory.querySelector('.count')!.textContent!.trim()).toBe('0 results');
  });

  it('clears the filters', async () => {
    setup();
    const { fixture, el } = await openTab('Armory');
    await search(fixture, el, 'zzzz no such item');
    expect(el.textContent).toContain('No items match');
    button(el.querySelector('app-armory-tab')!, 'Clear filters').click();
    await fixture.whenStable();
    expect(
      el.querySelector('app-armory-tab input[type="search"]')!.getAttribute('value'),
    ).toBeFalsy();
    expect(el.querySelectorAll('app-armory-tab .results li').length).toBe(50);
  });

  it('buys a stack in one batch: item, gold and log', async () => {
    setup(20);
    const { fixture, el } = await openTab('Armory');
    await search(fixture, el, 'bargain restore health');
    el.querySelector<HTMLButtonElement>('app-armory-tab .row')!.click();
    await fixture.whenStable();
    const details = el.querySelector('app-armory-details')!;
    type(details.querySelector('input')!, '3');
    await fixture.whenStable();
    const buy = button(details, 'Buy');
    expect(buy.textContent).toContain('15 gold');
    buy.click();
    await fixture.whenStable();

    expect(backend.commitInventory).toHaveBeenCalledTimes(1);
    expect(backend.items).toEqual([
      expect.objectContaining({
        catalogId: 'bargain-restore-health',
        quantity: 3,
        acquiredBy: 'bought',
        pricePaid: 15,
      }),
    ]);
    const [, change] = backend.commitInventory.mock.calls[0];
    expect(change.playState?.gold).toBe(5);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Manami bought Bargain Restore Health x3 (15 gold)' }),
    );
  });

  it('disables Buy with the reason when gold is short, and Add still works', async () => {
    setup(4);
    const { fixture, el } = await openTab('Armory');
    await search(fixture, el, 'bargain restore health');
    el.querySelector<HTMLButtonElement>('app-armory-tab .row')!.click();
    await fixture.whenStable();
    const details = el.querySelector('app-armory-details')!;
    const buy = button(details, 'Buy');
    expect(buy.getAttribute('aria-disabled')).toBe('true');
    expect(details.textContent).toContain('Not enough gold: costs 5, you have 4');
    buy.click();
    await fixture.whenStable();
    expect(backend.commitInventory).not.toHaveBeenCalled();

    button(details, 'Add').click();
    await fixture.whenStable();
    expect(backend.items).toEqual([
      expect.objectContaining({ catalogId: 'bargain-restore-health', acquiredBy: 'added' }),
    ]);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Manami added Bargain Restore Health (free)' }),
    );
  });

  it('groups a stack in the inventory and drinks two of it at once, through the picker', async () => {
    setup();
    backend.items = [
      item('bargain-restore-health', { quantity: 1 }),
      item('bargain-restore-health', { quantity: 2 }),
    ];
    const { fixture, el } = await openTab('Inventory');
    const rows = el.querySelectorAll('app-inventory-item');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('3');
    button(rows[0], 'Drink').click();
    await pick(fixture, 2, 'Drink');
    expect(backend.items.reduce((n, i) => n + i.quantity, 0)).toBe(1);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Manami drank 2× Bargain Restore Health' }),
    );
    // A single one is drunk at once, without the picker.
    button(el.querySelector('app-inventory-item')!, 'Drink').click();
    await fixture.whenStable();
    expect(document.querySelector('app-quantity-dialog')).toBeNull();
    expect(backend.items).toEqual([]);
  });

  it('sells part of a stack: the gold, the stack and one journal line', async () => {
    setup(20);
    backend.items = [item('bargain-restore-health', { quantity: 5 })];
    const { fixture, el } = await openTab('Inventory');
    button(el.querySelector('app-inventory-item')!, 'Sell').click();
    await pick(fixture, 4, 'Sell');
    expect(backend.items.map((i) => i.quantity)).toEqual([1]);
    const [, change] = backend.commitInventory.mock.calls[0];
    expect(change.playState?.gold).toBe(30);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Manami sold 4× Bargain Restore Health (10 gold)' }),
    );
  });

  it('refuses gloves under gauntlets when equipping', async () => {
    setup();
    backend.items = [item('iron:gauntlet', { equipped: true }), item('common-gloves')];
    const { fixture, el } = await openTab('Inventory');
    const gloves = [...el.querySelectorAll('app-inventory-item')].find((r) =>
      r.textContent!.includes('Gloves'),
    )!;
    button(gloves, 'Equip').click();
    await fixture.whenStable();
    expect(el.textContent).toContain("Gloves can't be worn under gauntlets");
    expect(backend.items.find((i) => i.catalogId === 'common-gloves')!.equipped).toBe(false);
  });
});
