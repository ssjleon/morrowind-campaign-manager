import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeCampaignBackend, FakeTradeBackend, testCampaign } from '../../campaigns/testing';
import { WriteTimeoutError } from '../../core/firestore-errors';
import { InventoryItem, Trade, WithId } from '../../models';
import { OWN_ITEM_CHANGED, TradeRefusedError } from '../../services/trade-backend';
import { CharacterSheetPage } from './character-sheet';
import { NO_ANSWER_LAST_STEP } from './character-trades';
import { testCharacter } from './logic/testing';
import { FakeSheetBackend, sheetProviders } from './sheet-testing';

const COPY = {
  catalogId: 'iron-longsword',
  quantity: 1,
  usesSpent: 0,
  charge: null,
  soul: null,
  customName: null,
  customEnchantment: null,
  brew: null,
};
const own = (id: string, more: Partial<InventoryItem> = {}): WithId<InventoryItem> => ({
  ...COPY,
  equipped: false,
  acquiredBy: 'added',
  pricePaid: null,
  addedAt: new Date(),
  id,
  ...more,
});

/** Bob offers Alice (char-1) a damaged sword. */
function trade(change: Partial<WithId<Trade>> = {}): WithId<Trade> {
  return {
    id: 'alice_bob',
    key: 'k1',
    players: ['alice', 'bob'],
    from: { uid: 'bob', characterId: 'char-b', name: 'Bolvyn' },
    to: { uid: 'alice', characterId: 'char-1', name: null },
    gives: [{ itemId: 'b1', item: { ...COPY, durability: 7 } }],
    returns: [],
    givesText: 'Iron Longsword',
    returnsText: 'nothing',
    status: 'offered',
    closedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...change,
  };
}

/** Trades on the sheet: the count, the answers and the picker. */
describe('Trades on the sheet', () => {
  let backend: FakeSheetBackend;
  let trades: FakeTradeBackend;
  let campaigns: FakeCampaignBackend;

  function setup(campaignId: string | null = 'camp-1') {
    localStorage.clear();
    const fakes = sheetProviders();
    ({ backend, trades, campaigns } = fakes);
    backend.docs.set('char-1', testCharacter({ name: 'Nerevar' }, { campaignId }));
    campaigns.add(
      testCampaign({
        members: {
          alice: { characterId: 'char-1', playerName: 'Alice', characterName: 'Nerevar' },
          bob: { characterId: 'char-b', playerName: 'Bob', characterName: 'Bolvyn' },
          carol: { characterId: 'char-c', playerName: 'Carol' },
        },
      }),
    );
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
  const dialog = () => document.querySelector('app-trade-dialog')!;

  async function openTrades(el: HTMLElement, settle: () => Promise<void>) {
    el.querySelector<HTMLButtonElement>('button.campaign')!.click();
    await settle();
    button(document.querySelector('app-campaign-dialog')!, 'Trade').click();
    await settle();
    await settle();
  }

  afterEach(() => document.querySelector('.cdk-overlay-container')?.replaceChildren());

  it('counts what needs an answer on the campaign button; a gift accepted twice moves once', async () => {
    setup();
    trades.put(trade());
    const { el, settle } = await render();
    expect(text(el.querySelector('.campaign .badge'))).toBe('1 trade needs your answer');
    await openTrades(el, settle);
    expect(text(dialog())).toContain('Trade with Bolvyn (Bob)');
    expect(text(dialog().querySelector('summary'))).toMatch(
      /^Iron Longsword \(durability 7\/\d+\)/,
    );
    const accept = button(dialog(), 'Accept as a gift');
    accept.click();
    accept.click();
    await settle();
    expect(trades.calls).toEqual(['complete(alice_bob)']);
    expect(el.querySelector('.campaign .badge')).toBeNull();
    expect(text(dialog())).toContain('Completed. You gave: nothing. You received: Iron Longsword.');
    expect(document.activeElement?.id).toBe('trade-title');
  });

  it('adds items in return: how many, the reasons, and no more than three', async () => {
    setup();
    trades.put(trade());
    backend.setItems([
      own('arrows', { catalogId: 'iron-arrow', quantity: 20 }),
      own('worn', { equipped: true }),
      own('d1', { durability: 1 }),
      own('d2', { durability: 2 }),
      own('d3', { durability: 3 }),
    ] as never);
    const { el, settle } = await render();
    await openTrades(el, settle);
    button(dialog(), 'Add items in return').click();
    await settle();
    const row = (name: string) =>
      [...dialog().querySelectorAll('.picker li')].find((l) => text(l).includes(name))!;
    const box = (name: string) => row(name).querySelector<HTMLInputElement>('[type=checkbox]')!;
    expect(box('Equipped').disabled).toBe(true);
    expect(text(row('Equipped'))).toContain('Equipped: unequip it first');
    const submit = () => button(dialog(), 'Add to the trade');
    expect(submit().disabled).toBe(true);

    box('Iron Arrow').click();
    await settle();
    const count = row('Iron Arrow').querySelector<HTMLInputElement>('[type=number]')!;
    count.value = '21';
    count.dispatchEvent(new Event('input'));
    await settle();
    expect(submit().disabled).toBe(true);
    expect(text(dialog())).toContain('a whole number from 1 to 20');
    count.value = '12';
    count.dispatchEvent(new Event('input'));
    for (const d of ['durability 1/', 'durability 2/', 'durability 3/']) box(d).click();
    await settle();
    expect(submit().disabled).toBe(true);
    expect(text(dialog())).toContain('At most 3 items per side');
    box('durability 2/').click();
    box('durability 3/').click();
    await settle();
    submit().click();
    await settle();
    expect(trades.calls).toHaveLength(1);
    expect(trades.calls[0]).toContain('{"itemId":"arrows","quantity":12}');
    expect(trades.calls[0]).toContain('12× Iron Arrow');
    expect(text(dialog())).toContain('Waiting for Bolvyn (Bob).');
    expect(el.querySelector('.campaign .badge')).toBeNull();
  });

  it('offers to another member; a pair has one open trade', async () => {
    setup();
    trades.put(trade());
    backend.setItems([own('s1')] as never);
    const { el, settle } = await render();
    await openTrades(el, settle);
    button(dialog(), 'New trade').click();
    await settle();
    expect([...dialog().querySelectorAll('option')].map(text)).toEqual(['Carol']);
    dialog().querySelector<HTMLInputElement>('.picker [type=checkbox]')!.click();
    await settle();
    button(dialog(), 'Offer').click();
    await settle();
    expect(trades.calls).toEqual([
      'offer(alice -> carol: [{"itemId":"s1","quantity":1}]: Iron Longsword)',
    ]);
    // Carol declines it: the message about waiting goes.
    const mine = trade({
      id: 'alice_carol',
      key: 'k2',
      players: ['alice', 'carol'],
      from: { uid: 'alice', characterId: 'char-1', name: 'Nerevar' },
      to: { uid: 'carol', characterId: 'char-c', name: null },
    });
    trades.put(mine);
    await settle();
    expect(text(dialog())).toContain('Nothing moves until they answer.');
    trades.put({ ...mine, status: 'declined', closedBy: 'carol' });
    await settle();
    expect(text(dialog())).not.toContain('Nothing moves until they answer.');
  });

  it('never offers to somebody else when the picked player opens a trade meanwhile', async () => {
    setup();
    backend.setItems([own('s1')] as never);
    const { el, settle } = await render();
    await openTrades(el, settle);
    button(dialog(), 'New trade').click();
    await settle();
    dialog().querySelector<HTMLInputElement>('.picker [type=checkbox]')!.click();
    await settle();
    expect(button(dialog(), 'Offer').disabled).toBe(false);
    trades.put(trade());
    await settle();
    expect(button(dialog(), 'Offer').disabled).toBe(true);
    expect(text(dialog())).toContain('Bolvyn (Bob) has just opened a trade with you');
    const select = dialog().querySelector('select')!;
    select.value = 'carol';
    select.dispatchEvent(new Event('change'));
    await settle();
    button(dialog(), 'Offer').click();
    await settle();
    expect(trades.calls[0]).toContain('offer(alice -> carol');
  });

  it('says which of your items changed, and doesn’t let you confirm', async () => {
    setup();
    trades.put(
      trade({
        from: { uid: 'alice', characterId: 'char-1', name: 'Nerevar' },
        to: { uid: 'bob', characterId: 'char-b', name: 'Bolvyn' },
        gives: [{ itemId: 's1', item: COPY }],
        returns: [{ itemId: 'b1', item: COPY }],
        status: 'countered',
      }),
    );
    backend.setItems([own('s1')] as never);
    const { el, settle } = await render();
    await openTrades(el, settle);
    expect(button(dialog(), 'Confirm trade').disabled).toBe(false);
    backend.setItems([own('s1', { durability: 3 })] as never);
    await settle();
    expect(button(dialog(), 'Confirm trade').disabled).toBe(true);
    expect(text(dialog())).toContain('Sold, used, equipped or changed since you offered it.');
    button(dialog(), 'Decline').click();
    await settle();
    expect(trades.calls).toEqual(['declined(alice_bob)']);
    expect(text(dialog())).toContain('Declined by you. Nothing was moved.');
  });

  it('explains a refusal, and an unanswered last step', async () => {
    setup();
    trades.put(trade());
    const { el, settle } = await render();
    await openTrades(el, settle);
    trades.failNext = new TradeRefusedError(OWN_ITEM_CHANGED);
    button(dialog(), 'Accept as a gift').click();
    await settle();
    expect(text(dialog().querySelector('[role=alert]'))).toBe(OWN_ITEM_CHANGED);
    trades.failNext = new WriteTimeoutError(15_000);
    button(dialog(), 'Accept as a gift').click();
    await settle();
    expect(text(dialog().querySelector('[role=alert]'))).toBe(NO_ANSWER_LAST_STEP);
    // It had gone through: the message makes way for the trade's new state.
    trades.put(trade({ status: 'completed', closedBy: 'alice' }));
    await settle();
    expect(dialog().querySelector('[role=alert]')).toBeNull();
    expect(text(dialog())).toContain('Completed. You gave: nothing.');
  });

  it('has no trades outside a campaign, nor those of another character', async () => {
    setup(null);
    trades.put(trade());
    const { el } = await render();
    expect(el.querySelector('.campaign .badge')).toBeNull();
    TestBed.resetTestingModule();
    setup();
    trades.put(trade({ to: { uid: 'alice', characterId: 'char-2', name: null } }));
    expect((await render()).el.querySelector('.campaign .badge')).toBeNull();
  });

  it('names a character the campaign has no name for, once the trade knows it', async () => {
    setup();
    const carol = { uid: 'carol', characterId: 'char-c' };
    trades.put(
      trade({ id: 'alice_carol', players: ['alice', 'carol'], from: { ...carol, name: 'Caius' } }),
    );
    const { el, settle } = await render();
    await openTrades(el, settle);
    expect(text(dialog())).toContain('Trade with Caius (Carol)');
  });
});
