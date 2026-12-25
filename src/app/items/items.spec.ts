import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeCustomItemBackend, FakeOfferBackend } from '../campaigns/testing';
import { sheetProviders } from '../pages/character-sheet/sheet-testing';
import { CustomItemDialogService } from './custom-item-dialog';
import { GiveDialogService, GiveOptions } from './give-dialog';
import { LootDialogService } from './loot-dialog';
import { OffersPanel } from './offers-panel';
import { ItemLibraryPage } from '../pages/item-library/item-library';
import { provideRouter } from '@angular/router';

@Component({
  selector: 'app-host',
  imports: [OffersPanel],
  template: `<app-offers-panel campaignId="camp-1" />`,
})
class Host {}

/** The DM's side: the Give, custom item and loot dialogs, the offers list and /items. */
describe('Giving items', () => {
  let offers: FakeOfferBackend;
  let library: FakeCustomItemBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };

  const party = [
    { playerId: 'bob', characterId: 'char-bob', name: 'Vivec' },
    { playerId: 'cy', characterId: 'char-cy', name: 'Almalexia' },
  ];
  const base: GiveOptions = { campaignId: 'camp-1', party, to: 'bob' };

  beforeEach(() => {
    const fakes = sheetProviders();
    ({ offers, customItems: library, confirm } = fakes);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...fakes.providers] });
  });
  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((e) => e.remove()));

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r));
      TestBed.tick();
    }
  };
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const last = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].at(-1)!;
  const button = (root: ParentNode, name: string) =>
    [...root.querySelectorAll('button')].find((b) => text(b).startsWith(name))!;
  /** The field whose label starts with `name` (wrapped by the label first, then by id). */
  const field = (root: ParentNode, name: string) => {
    const labels = [...root.querySelectorAll('label')].filter((l) => text(l).startsWith(name));
    const wrapped = labels.map((l) => l.querySelector<HTMLInputElement>('input, select, textarea'));
    return (wrapped.find(Boolean) ??
      document.getElementById(labels[0].htmlFor)) as HTMLInputElement;
  };
  const has = (root: ParentNode, name: string) =>
    [...root.querySelectorAll('label, legend')].some((l) => text(l).startsWith(name));

  async function type(root: ParentNode, name: string, value: string) {
    const f = field(root, name);
    f.value = value;
    f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  }
  async function click(root: ParentNode, name: string) {
    button(root, name).click();
    await settle();
  }

  it('offers thrown weapons as one stack from the Armory', async () => {
    const done = TestBed.inject(GiveDialogService).give(base);
    await settle();
    const dialog = last('app-give-dialog');
    expect(text(dialog.querySelector('h2'))).toBe('Give an item to Vivec');
    await type(dialog, 'Search by name', 'iron throwing knife');
    dialog.querySelector<HTMLButtonElement>('.results .row')!.click();
    await settle();
    await click(dialog, 'Give this');
    await type(dialog, 'Quantity', '1000');
    await click(dialog, 'Offer');
    expect(text(dialog)).toContain('Enter a quantity from 1 to 999');
    await type(dialog, 'Quantity', '12');
    await type(dialog, 'Message', 'Careful, sharp.');
    await click(dialog, 'Offer');
    expect(await done).toBe('Offered 12× Iron Throwing Knife to Vivec.');
    const [offer] = [...offers.offers.values()];
    expect(offer).toMatchObject({ quantity: 12, ownerId: 'bob', message: 'Careful, sharp.' });
    // Announced in the party Journal unless the DM ticks the box.
    expect(offer.quiet).toBe(false);
    expect(offers.offers.size).toBe(1);
  });

  it('writes a custom item, saves it in the library and offers a copy', async () => {
    const done = TestBed.inject(GiveDialogService).give(base);
    await settle();
    const give = last('app-give-dialog');
    await click(give, 'New custom item');
    const form = last('app-custom-item-dialog');
    // The category decides the fields; the quest tick starts on.
    expect(form.querySelector<HTMLInputElement>('#custom-quest')!.checked).toBe(true);
    await type(form, 'Category', 'weapon');
    expect(has(form, 'Text to read')).toBe(false);
    await click(form, 'Save');
    expect(text(form.querySelector('.problems'))).toContain('Give the item a name');
    await type(form, 'Name', 'Trueflame');
    await type(form, 'Weapon type', 'Longsword');
    expect(field(form, 'Damage').value).toBe('1d8');
    expect(has(form, 'Durability')).toBe(true);
    // A half-typed "-" is not wiped: the value counts as missing until a number follows.
    await type(form, 'Damage bonus', '');
    expect(text(form.querySelector('.problems'))).toContain('Damage bonus');
    await type(form, 'Damage bonus', '-1');
    await click(form, 'Save');
    expect(library.calls).toEqual(['create(Trueflame)']);
    const quiet = [...give.querySelectorAll('label')].find((l) =>
      l.textContent!.includes("Don't announce this in the party Journal"),
    )!;
    expect(quiet.querySelector('input')!.checked).toBe(false);
    quiet.querySelector('input')!.click();
    await settle();
    await click(give, 'Offer');
    expect([...offers.offers.values()][0].quiet).toBe(true);
    expect(await done).toBe('Offered Trueflame to Vivec.');
    expect([...offers.offers.values()][0].item).toMatchObject({
      catalogId: 'custom-item',
      custom: { category: 'weapon', stats: { type: 'Longsword', materialBonus: -1 } },
    });
  });

  it('hides durability for a thrown weapon, and copies an Armory item without its gaps', async () => {
    const save = vi.fn(async () => null);
    const done = TestBed.inject(CustomItemDialogService).edit({
      title: 'New custom item',
      initial: null,
      save,
    });
    await settle();
    const form = last('app-custom-item-dialog');
    await type(form, 'Category', 'weapon');
    await type(form, 'Weapon type', 'Dart');
    expect(has(form, 'Durability')).toBe(false);
    expect(has(form, 'Normal range')).toBe(true);
    // Azura's Star has no soul limit in the book: the field stays empty.
    await type(form, 'Search by name', "azura's star");
    form.querySelector<HTMLButtonElement>('.results .row')!.click();
    await settle();
    await click(form, 'Start from this');
    expect(field(form, 'Name').value).toBe("Azura's Star");
    expect(field(form, 'Holds a soul up to').value).toBe('');
    await click(form, 'Save');
    expect(save).toHaveBeenCalled();
    expect(await done).toMatchObject({ stats: { tool: 'soul gem', holdsUpTo: null } });
  });

  it('builds a spell enchantment with the book cost and a potion from the tables', async () => {
    const save = vi.fn(async () => null);
    void TestBed.inject(CustomItemDialogService).edit({ title: 'New', initial: null, save });
    await settle();
    const form = last('app-custom-item-dialog');
    await type(form, 'Category', 'clothing');
    await type(form, 'Name', 'Ring of Fire');
    await type(form, 'Where it comes from', 'spells');
    await type(form, 'Spell', 'firebite');
    const cost = Number(field(form, 'Cost per use').value);
    expect(cost).toBeGreaterThan(0);
    await type(form, 'Full charge', String(cost * 5));
    expect(text(form)).toContain('5 uses when full');
    await type(form, 'Save DC', '15');
    await type(form, 'Spell attack bonus', '7');
    await click(form, 'Save');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        enchantment: expect.objectContaining({ from: 'spells', costPerUse: cost, saveDC: 15 }),
      }),
    );

    void TestBed.inject(CustomItemDialogService).edit({ title: 'New', initial: null, save });
    await settle();
    const potion = last('app-custom-item-dialog');
    await type(potion, 'Category', 'potion');
    await type(potion, 'Name', 'Healing draught');
    await type(potion, 'Quality', 'Standard');
    await click(potion, 'Add an effect');
    await type(potion, 'Effect', 'Restore Health');
    const standard = field(potion, 'Strength').value;
    expect(standard).toMatch(/d/);
    // The book's numbers follow the quality until the DM changes them.
    await type(potion, 'Quality', 'Exclusive');
    expect(field(potion, 'Strength').value).not.toBe(standard);
    await type(potion, 'Strength', '9d9');
    await type(potion, 'Quality', 'Standard');
    expect(field(potion, 'Strength').value).toBe('9d9');
  });

  it('reads loot: exact items at once, the rest through the form without the quest tick', async () => {
    TestBed.inject(LootDialogService).open({
      campaignId: 'camp-1',
      party,
      enemy: 'Goblin',
      loot: 'Wolf Pelt, 2 Netch Leather, 5–11 Dwarven Darts, random goblin weapon, 2d10 gold',
    });
    await settle();
    const loot = last('app-loot-dialog');
    const rows = [...loot.querySelectorAll('.items > li')];
    expect(rows).toHaveLength(5);
    expect(rows[4].querySelector('button')).toBeNull();
    expect(rows[3].querySelector('button')).toBeNull();
    // A rolled count is shown; the DM types the number.
    await click(rows[2], 'Give');
    let give = last('app-give-dialog');
    expect(text(give)).toContain('The Bestiary says 5–11');
    expect(field(give, 'Quantity').value).toBe('');
    await click(give, 'Cancel');

    await click(rows[0], 'Create custom item');
    const form = last('app-custom-item-dialog');
    expect(field(form, 'Name').value).toBe('Wolf Pelt');
    expect(form.querySelector<HTMLInputElement>('#custom-quest')!.checked).toBe(false);
    await click(form, 'Save');
    give = last('app-give-dialog');
    await type(give, 'Give to', 'cy');
    await click(give, 'Offer');
    expect(text(loot)).toContain('Offered Wolf Pelt to Almalexia.');
    expect([...offers.offers.values()][0].item.custom).toMatchObject({
      category: 'other',
      stats: { questItem: false },
    });
  });

  it('lists the offers live: withdraw a waiting one, clear the answered', async () => {
    const fixture = TestBed.createComponent(Host);
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    expect(text(el)).toContain('Nothing offered yet');
    const offer = {
      characterId: 'char-bob',
      ownerId: 'bob',
      characterName: 'Vivec',
      item: { catalogId: 'iron-dagger', name: 'Iron Dagger', custom: null },
      quantity: 1,
      message: '',
      createdAt: new Date(),
      updatedAt: null,
    };
    offers.put({ ...offer, id: 'a', status: 'pending', noted: 'pending' });
    offers.put({ ...offer, id: 'b', status: 'accepted', noted: 'accepted' });
    await settle();
    expect(text(el)).toContain('Waiting for an answer');
    expect(text(el)).toContain('Accepted');
    await click(el, 'Clear answered (1)');
    await click(el, 'Withdraw');
    expect(offers.calls).toEqual(['clear(b)', 'withdraw(a)']);
    expect(text(el)).toContain('Withdrawn');
    // The player hasn't been told yet: it can't be cleared away.
    expect(button(el, 'Clear answered')).toBeUndefined();
  });

  it('asks whether a custom helmet is open', async () => {
    const fixture = TestBed.createComponent(ItemLibraryPage);
    await settle();
    await click(fixture.nativeElement as HTMLElement, 'New item');
    const form = last('app-custom-item-dialog');
    await type(form, 'Category', 'armor');
    expect(has(form, 'Helmet')).toBe(false);
    await type(form, 'Slot', 'helm');
    expect(field(form, 'Helmet').value).toBe('closed');
    await type(form, 'Name', 'Scale hood');
    await type(form, 'Armor points', '5');
    await type(form, 'Helmet', 'open');
    await click(form, 'Save');
    expect(library.items.get('item-1')!.item.stats).toMatchObject({ slot: 'helm', open: true });
  });

  it('/items: create, duplicate, edit and delete', async () => {
    const fixture = TestBed.createComponent(ItemLibraryPage);
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    expect(text(el)).toContain('No custom items yet');
    await click(el, 'New item');
    let form = last('app-custom-item-dialog');
    await type(form, 'Name', 'Old map');
    await click(form, 'Save');
    expect(text(el)).toContain('Old map was saved.');
    await click(el, 'Duplicate');
    expect(library.items.size).toBe(2);
    expect(text(el)).toContain('Old map (copy)');
    await click(el, 'Edit');
    form = last('app-custom-item-dialog');
    await type(form, 'Value', '30');
    await click(form, 'Save');
    expect(library.items.get('item-1')!.item.price).toBe(30);
    await click(el, 'Delete');
    expect(confirm.ask).toHaveBeenCalled();
    expect(library.items.size).toBe(1);
  });
});
