import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeCampaignBackend, testCampaign, testRequest } from '../../campaigns/testing';
import { CharacterSheetPage } from './character-sheet';
import { testCharacter } from './logic/testing';
import { FakeSheetBackend, sheetProviders } from './sheet-testing';

/** The sheet's campaign button, the DM's answers and the "not yours" state. */
describe('Campaign membership on the sheet', () => {
  let backend: FakeSheetBackend;
  let campaigns: FakeCampaignBackend;

  function setup(character = testCharacter({ name: 'Nerevar' })) {
    localStorage.clear();
    const fakes = sheetProviders();
    backend = fakes.backend;
    campaigns = fakes.campaigns;
    backend.docs.set('char-1', character);
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [provideRouter([]), ...fakes.providers],
    });
  }

  async function render() {
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const campaignButton = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('app-sheet-header button.campaign')!;

  it('offers Join campaign next to Level', async () => {
    setup();
    const { el } = await render();
    const button = campaignButton(el);
    expect(button.textContent?.trim()).toBe('Join campaign');
    expect(button.previousElementSibling?.textContent?.trim()).toBe('Level');
  });

  it('reads "Request sent: <campaign>" while a request is pending', async () => {
    setup();
    campaigns.setRequest(testRequest({ characterId: 'char-1', campaignName: 'Ashlands' }));
    const { el } = await render();
    expect(campaignButton(el).textContent?.trim()).toBe('Request sent: Ashlands');
  });

  it("shows the campaign's name while the character is in it", async () => {
    setup(testCharacter({ name: 'Nerevar' }, { campaignId: 'camp-1' }));
    campaigns.add(testCampaign({ name: 'The Red Year' }));
    const { el } = await render();
    expect(campaignButton(el).textContent).toContain('The Red Year');
  });

  it('an accepted request: the button shows the campaign, a notice, the answer confirmed', async () => {
    setup();
    campaigns.add(testCampaign({ name: 'The Red Year' }));
    campaigns.setRequest(testRequest({ characterId: 'char-1' }));
    const { fixture, el } = await render();
    campaigns.setRequest(testRequest({ characterId: 'char-1', status: 'accepted' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaignButton(el).textContent).toContain('The Red Year');
    expect(el.querySelector('.notice')?.textContent).toContain('Nerevar joined The Red Year');
    expect(campaigns.calls).toContain('closeRequest(char-1)');
  });

  it('a removal: the button goes back to Join campaign, with a notice', async () => {
    setup(testCharacter({ name: 'Nerevar' }, { campaignId: 'camp-1' }));
    campaigns.add(testCampaign({ name: 'The Red Year' }));
    const { fixture, el } = await render();
    campaigns.setRequest(testRequest({ characterId: 'char-1', status: 'removed' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaignButton(el).textContent?.trim()).toBe('Join campaign');
    expect(el.querySelector('.notice')?.textContent).toContain(
      'The DM removed Nerevar from The Red Year',
    );
  });

  it('a declined request is shown once and confirmed', async () => {
    setup();
    campaigns.setRequest(testRequest({ characterId: 'char-1', status: 'declined' }));
    const { el } = await render();
    expect(el.querySelector('.notice')?.textContent).toContain('declined');
    expect(campaigns.calls.filter((c) => c === 'closeRequest(char-1)')).toHaveLength(1);
    expect(campaignButton(el).textContent?.trim()).toBe('Join campaign');
  });

  it("refuses another player's character (a DM may read their party's)", async () => {
    setup(testCharacter({ name: 'Nerevar' }, { ownerId: 'bob' }));
    const { el } = await render();
    expect(el.textContent).toContain("Another player's character");
    expect(el.querySelector('app-sheet-header')).toBeNull();
  });

  it('the dialog looks a code up, shows the campaign and sends the request', async () => {
    setup();
    campaigns.add(testCampaign({ name: 'The Red Year' }));
    const { fixture, el } = await render();
    campaignButton(el).click();
    await fixture.whenStable();
    const dialog = document.querySelector('app-campaign-dialog')!;
    const input = dialog.querySelector<HTMLInputElement>('#campaign-code')!;
    input.value = 'abc-234';
    input.dispatchEvent(new Event('input'));
    dialog.querySelector<HTMLButtonElement>('.code-form button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dialog.textContent).toContain('Spells are bought in town only.');
    const send = [...dialog.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Send request'),
    )!;
    send.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(campaigns.calls).toContain('sendRequest(char-1)');
    expect(campaignButton(el).textContent?.trim()).toBe('Request sent: The Red Year');
    expect(dialog.textContent).toContain('Cancel request');
    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Close'))!.click();
  });
});
