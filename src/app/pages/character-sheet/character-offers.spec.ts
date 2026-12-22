import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeOfferBackend, testCampaign } from '../../campaigns/testing';
import { acceptedItem } from '../../campaigns/offers';
import { CustomItem, Offer, WithId } from '../../models';
import { blankCustomItem } from '../../rules/custom-items';
import { JournalBackend } from '../../services/journal-backend';
import { CharacterSheetPage } from './character-sheet';
import { testCharacter } from './logic/testing';
import { FakeSheetBackend, sheetProviders } from './sheet-testing';

const letter: CustomItem = {
  ...blankCustomItem('other'),
  name: 'Sealed letter',
  description: 'The wax shows a moth.',
  weight: 0.1,
  price: 12,
  stats: { questItem: true, text: 'Meet me at Ald-ruhn.' },
} as CustomItem;

function offer(change: Partial<WithId<Offer>> = {}): WithId<Offer> {
  return {
    id: 'o1',
    characterId: 'char-1',
    ownerId: 'alice',
    characterName: 'Nerevar',
    item: { catalogId: 'custom-item', name: letter.name, custom: letter },
    quantity: 1,
    message: 'You find this under the door.',
    status: 'pending',
    noted: null,
    createdAt: new Date(),
    updatedAt: null,
    ...change,
  };
}

/** What the DM offers, on the player's sheet, and the custom item once accepted. */
describe('Offers on the sheet', () => {
  let backend: FakeSheetBackend;
  let offers: FakeOfferBackend;
  let confirm: { ask: ReturnType<typeof vi.fn> };

  function setup(campaignId: string | null = 'camp-1') {
    localStorage.clear();
    const fakes = sheetProviders();
    ({ backend, offers, confirm } = fakes);
    backend.docs.set('char-1', testCharacter({ name: 'Nerevar' }, { campaignId }));
    fakes.campaigns.add(testCampaign());
    offers.onAccept = (o) =>
      backend.setItems([
        ...backend.items,
        { ...acceptedItem(o), addedAt: new Date(), id: o.id } as never,
      ]);
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [provideRouter([]), ...fakes.providers],
    });
  }

  async function render() {
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    const settle = async () => {
      await new Promise((r) => setTimeout(r));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    return { settle, el: fixture.nativeElement as HTMLElement };
  }

  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (root: ParentNode, name: string) =>
    [...root.querySelectorAll('button')].find((b) => text(b).startsWith(name))!;
  const dialog = () => document.querySelector('app-offers-dialog')!;

  it('counts them, shows everything, and accepting twice adds one item', async () => {
    setup();
    offers.put(offer());
    const { el, settle } = await render();
    expect(text(el.querySelector('.offers .badge'))).toBe('1 waiting');
    // Seen: written to the Journal once.
    expect(offers.calls).toEqual(['note(o1)']);
    button(el, 'Offers').click();
    await settle();
    expect(text(dialog())).toContain('“You find this under the door.”');
    expect(text(dialog())).toContain('The wax shows a moth.');
    expect(text(dialog())).toContain('Meet me at Ald-ruhn.');
    expect(text(dialog())).toContain("Can't be sold or damaged");
    const accept = button(dialog(), 'Accept');
    accept.click();
    accept.click();
    await settle();
    expect(backend.items).toHaveLength(1);
    expect(offers.calls.filter((c) => c === 'accepted(o1)')).toHaveLength(1);
    expect(text(dialog())).toContain('Sealed letter is in your inventory.');
    expect(text(dialog())).toContain('No offers waiting.');
    expect(el.querySelector('.offers .badge')).toBeNull();
    button(dialog(), 'Close').click();
    await settle();

    // In the inventory: labelled, readable, not sold, and dropping asks.
    button(el, 'Inventory').click();
    await settle();
    const row = el.querySelector('app-inventory-item')!;
    expect(text(row)).toContain('Sealed letter Custom');
    expect(text(row.querySelector('summary'))).toBe('Read');
    expect(button(row, 'Sell').getAttribute('aria-disabled')).toBe('true');
    expect(button(row, 'Damage')).toBeUndefined();
    confirm.ask.mockResolvedValueOnce(false);
    button(row, 'Drop').click();
    await settle();
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('quest item') }),
    );
    expect(backend.items).toHaveLength(1);
  });

  it('links to the party Journal in a campaign, without ever loading it', async () => {
    setup();
    const { el } = await render();
    expect(text(el.querySelector('a[href="/campaigns/camp-1/journal"]'))).toBe('Party Journal');
    // Its errors stay on its own page: the sheet never reads it.
    expect(TestBed.inject(JournalBackend)).toMatchObject({ queries: [], calls: [] });
  });

  it('says so when another tab answered first, and declining adds nothing', async () => {
    setup();
    offers.put(offer({ noted: 'pending' }));
    const { el, settle } = await render();
    button(el, 'Offers').click();
    await settle();
    // The other tab accepts just before this click's transaction runs.
    const now = offers.offers.get('o1')!;
    offers.offers.set('o1', { ...now, status: 'accepted' });
    button(dialog(), 'Accept').click();
    await settle();
    expect(backend.items).toHaveLength(0);
    expect(text(dialog())).toContain('was already answered or withdrawn');

    offers.put(offer({ id: 'o2', noted: 'pending' }));
    await settle();
    button(dialog(), 'Decline').click();
    await settle();
    expect(backend.items).toHaveLength(0);
    expect(offers.offers.get('o2')!.status).toBe('declined');
    button(dialog(), 'Close').click();
  });

  it('shows no offers outside a campaign, nor those of another character', async () => {
    setup(null);
    offers.put(offer());
    const { el } = await render();
    expect(button(el, 'Offers')).toBeUndefined();
    expect(offers.calls).toEqual([]);
  });

  it("ignores the player's other characters' offers", async () => {
    setup();
    offers.put(offer({ characterId: 'char-2' }));
    const { el } = await render();
    expect(button(el, 'Offers')).toBeDefined();
    expect(el.querySelector('.offers .badge')).toBeNull();
    expect(offers.calls).toEqual([]);
  });
});
