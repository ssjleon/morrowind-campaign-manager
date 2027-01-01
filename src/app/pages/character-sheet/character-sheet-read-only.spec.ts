import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import creaturesJson from '../../../../public/data/creatures.json';
import { FakeCampaignBackend, testCampaign } from '../../campaigns/testing';
import { AuthService } from '../../core/auth.service';
import { CharacterDoc, WithId } from '../../models';
import { CatalogEntry } from '../../rules/catalog';
import { CampaignBackend } from '../../services/campaign-backend';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { fullCatalog, item, testCharacter, testOf } from './logic/testing';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

/**
 * The DM's read-only view of a party member's sheet (/campaigns/:campaignId/party/:id): the
 * whole sheet shows, but no control that changes the character is there, and nothing is
 * ever written, whatever is clicked.
 */
describe('CharacterSheetPage, DM read-only view', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let campaigns: FakeCampaignBackend;

  const find = (test: (e: CatalogEntry) => boolean) => [...fullCatalog.values()].find(test)!.id;

  /** A Mage down at 0 Health, with gear of every kind, effects and afflictions. */
  function character(overrides: Partial<WithId<CharacterDoc>> = {}) {
    return testCharacter({ name: 'Nerevar' }, {
      campaignId: 'camp-1',
      resources: { health: 0, magicka: null, fatigue: null },
      tempHealth: 3,
      effects: [
        { id: 'e1', source: 'Potion', target: 'magicka', amount: 2 },
        { id: 'e2', source: 'Ogre', target: 'carry', kind: 'burden', amount: 9, duration: null },
        { id: 'e3', source: 'Bound Mace', target: 'bound', bound: 'mace', duration: '4 rounds' },
        {
          id: 'e4',
          source: 'Witbane',
          target: 'disease',
          disease: 'witbane',
          kind: 'common',
          attributes: ['intelligence'],
          symptoms: true,
          drain: { intelligence: 3 },
        },
        {
          id: 'e5',
          source: 'Summon Scamp',
          target: 'creature',
          kind: 'summon',
          sourceKey: 'creature:scamp',
          name: 'Scamp',
          color: 'daedra',
          lost: 2,
          temp: 0,
          duration: '10 rounds',
        },
        {
          id: 'w1',
          target: 'creature',
          kind: 'controlled',
          by: 'command',
          sourceKey: 'creature:wolf',
          name: 'Wolf',
          color: 'beasts',
          source: 'Command Creature',
          lost: 4,
          max: 27,
          fatigueSpent: 5,
          temp: 0,
          duration: '6 rounds',
        },
      ],
      conditions: [{ id: 'blinded', source: 'Ash', duration: '1 minute' }],
      addedDefenses: [
        {
          id: 'd1',
          defense: 'weakness',
          type: 'fire',
          source: 'Curse',
          duration: null,
          resistEffect: false,
        },
      ],
      notes: 'Find the Nerevarine.',
      deathSaves: { successes: 1, failures: 2, massive: false },
      ...overrides,
    } as never);
  }

  function setup(uid = 'dm') {
    localStorage.clear();
    const fakes = sheetProviders();
    fakes.files['creatures'] = creaturesJson;
    backend = fakes.backend;
    log = fakes.log;
    campaigns = fakes.campaigns;
    backend.docs.set('char-1', character());
    backend.items = [
      { ...item('iron-dagger', { equipped: true }), id: 'i1' },
      {
        ...item(
          find((e) => !!e.potion && !e.potion.poison),
          { quantity: 2 },
        ),
        id: 'i2',
      },
      { ...item(find((e) => !!e.scroll)), id: 'i3' },
      { ...item(find((e) => !!e.ingredientEffects?.length)), id: 'i4' },
      { ...item(find((e) => !!e.soulCapacity)), id: 'i5' },
    ];
    campaigns.add(
      testCampaign({ members: { alice: { characterId: 'char-1', playerName: 'Alice' } } }),
    );
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: AuthService, useValue: { user: signal({ uid }) } },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
  }

  async function render(campaignId: string | null = 'camp-1') {
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    if (campaignId) fixture.componentRef.setInput('campaignId', campaignId);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  /** Words that start a control which changes the character. */
  const ACTION =
    /^(Cast|Use|Turn on|End|Equip|Unequip|Drop|Sell|Drink|Eat|Apply|Read|Buy|Add|Level|Short rest|Long rest|Spend|Fortify|Adjust|Damage|Restore|Remove|Wipe|Brew|Roll|Shout|Rename|Repair|Smith|Enchant|Fill|Recharge|Trap soul|Join campaign|Voice ready|Pay 1|Regain|Trade|Offer|Accept|Decline|Power|Overcharge|Leave|Mark as cured)\b/;
  /** Controls that only show things: tabs, folds, disclosures, paging, filters, closing. */
  const VIEW_ONLY = /^(Prev|Next|Clear filters|Close|Retry|Dismiss)/;

  function isViewOnly(b: HTMLButtonElement): boolean {
    if (b.getAttribute('role') === 'tab') return true;
    // Disclosures (folds, details, breakdowns, drawers) and explanations (info tips).
    // Roll and action buttons also carry aria-expanded (their result popover): never view-only.
    if (b.closest('app-roll-button') || b.getAttribute('aria-haspopup') === 'dialog') return false;
    if (b.hasAttribute('aria-expanded') || b.closest('app-info-tip')) return true;
    return VIEW_ONLY.test(b.textContent!.trim());
  }

  /** Every enabled control in the sheet, with what is wrong with it (if anything). */
  function problems(el: HTMLElement): string[] {
    const found: string[] = [];
    for (const b of el.querySelectorAll<HTMLButtonElement>('button')) {
      const text = b.textContent!.replace(/\s+/g, ' ').trim();
      if (b.disabled) continue;
      if (isViewOnly(b)) continue;
      found.push(ACTION.test(text) ? `action: ${text}` : `unknown button: ${text}`);
    }
    for (const f of el.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
      if (f.disabled || f.readOnly) continue;
      if (f.closest('form[role="search"]') || f.type === 'search') continue;
      found.push(`field: ${f.outerHTML.slice(0, 80)}`);
    }
    return found;
  }

  /** Selects every tab of every tab list (Menu, Actions, inner blocks) and checks each. */
  async function walk(
    fixture: { whenStable(): Promise<unknown>; detectChanges(): void },
    el: HTMLElement,
  ) {
    const seen = new Set<string>();
    const all: string[] = [];
    for (let round = 0; round < 4; round++) {
      for (const tab of el.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
        const key = tab.id || tab.textContent!;
        if (seen.has(key)) continue;
        seen.add(key);
        tab.click();
        await fixture.whenStable();
        fixture.detectChanges();
        all.push(...problems(el).map((p) => `${tab.textContent!.trim()} → ${p}`));
        // Open a few closed rows (Armory details, Adjust...) and check what they show.
        const closed = [
          'app-armory-tab .results button.row',
          'app-attributes-panel button.adjust',
        ].flatMap((selector) => [...el.querySelectorAll<HTMLButtonElement>(selector)].slice(0, 2));
        for (const b of closed) {
          b.click();
          await fixture.whenStable();
          fixture.detectChanges();
          all.push(...problems(el).map((p) => `${tab.textContent!.trim()} (opened) → ${p}`));
        }
      }
    }
    return { problems: [...new Set(all)], tabs: seen.size };
  }

  it('shows the banner with the player and the way back', async () => {
    setup();
    const { el } = await render();
    const banner = el.querySelector('.viewing')!;
    expect(banner.textContent!.replace(/\s+/g, ' ')).toContain(
      'Viewing Nerevar (played by Alice) — read-only',
    );
    expect(banner.querySelector('a')!.getAttribute('href')).toBe('/campaigns/camp-1');
    expect(banner.querySelector('a')!.textContent).toContain('The Red Year');
  });

  it('shows the whole sheet, live, with nothing that changes the character', async () => {
    setup();
    const { fixture, el } = await render();
    // The whole sheet: header, attributes, skills, resources, death saves, the blocks, notes.
    for (const text of [
      'Nerevar',
      'Attributes',
      'Skills',
      'Health',
      'Death Saves',
      'Actions',
      'Menu',
    ]) {
      expect(el.textContent).toContain(text);
    }
    expect(el.querySelectorAll('app-affliction-strip li').length).toBeGreaterThanOrEqual(4);
    expect(el.querySelector('app-affliction-strip')!.textContent).toContain('Intelligence −3');
    expect(el.querySelector('app-disease-list')!.textContent).toContain('Witbane');
    // A summon: its Health and stat block, no Damage, rolls or Dismiss.
    const creatures = el.querySelector('app-creatures-panel')!;
    expect(creatures.textContent).toContain('Scamp (Nerevar)');
    expect(creatures.textContent).toMatch(/Health \d+ \/ \d+/);
    expect(creatures.querySelector('app-stat-block')).not.toBeNull();
    // A controlled one the same, without End control, and no save question.
    expect(creatures.textContent).toContain('Wolf (Nerevar)');
    expect(creatures.textContent).toContain('Health 23 / 27');
    expect(creatures.textContent).toContain('Magicka 20 / 20');
    expect(creatures.textContent).toContain('Fatigue 6 / 11');
    expect(creatures.querySelectorAll('button, input, select')).toHaveLength(0);
    expect(el.querySelector('app-control-questions')!.children).toHaveLength(0);
    const { problems: found, tabs } = await walk(fixture, el);
    expect(tabs).toBeGreaterThanOrEqual(10);
    expect(found).toEqual([]);
    // The notes show, read-only.
    const book = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (t) => t.textContent!.trim() === 'Notes',
    )!;
    book.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const notes = el.querySelector('textarea')!;
    expect(notes.value).toBe('Find the Nerevarine.');
    expect(notes.readOnly).toBe(true);

    // Live: the player's change arrives.
    backend.setDoc({
      ...character(),
      resources: { health: 5, magicka: null, fatigue: null },
    } as never);
    fixture.detectChanges();
    const meter = el.querySelector('app-resources-panel [role="meter"]')!;
    expect(meter.getAttribute('aria-valuenow')).toBe('5');
  });

  it("(control) the same check finds the actions on the player's own sheet", async () => {
    setup('alice');
    const { fixture, el } = await render(null);
    const { problems: found } = await walk(fixture, el);
    for (const action of [
      'Level',
      'Short rest',
      'Cast',
      'Unequip',
      'Drop',
      'Buy',
      'Remove',
      'Damage',
    ]) {
      expect(
        found.some((p) => p.includes(`: ${action}`) || p.includes(`×${action}`)),
        action,
      ).toBe(true);
    }
    expect(found.some((p) => p.includes('field: <textarea'))).toBe(true);
  });

  it('shows the damage options and their save DCs as text', async () => {
    setup();
    backend.docs.set('char-1', {
      ...character(),
      ...testOf('monk', 'nord', 5),
      ownerId: character().ownerId,
      campaignId: character().campaignId,
    });
    const { el } = await render();
    const attacks = el.querySelector('app-attacks-panel')!;
    expect(attacks.querySelector('input')).toBeNull();
    expect(attacks.textContent).toContain('Stunning Strike');
    expect(attacks.querySelector('app-dc-tip')!.textContent).toMatch(/DC \d+.*8 \+ Prof 3 \+ Agi/);
  });

  it('writes nothing, whatever is clicked', async () => {
    setup();
    const { fixture, el } = await render();
    // Click every control that is left, on every tab, twice over.
    for (let round = 0; round < 2; round++) {
      for (const tab of [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')]) {
        tab.click();
        await fixture.whenStable();
        fixture.detectChanges();
        for (const b of [...el.querySelectorAll<HTMLButtonElement>('button:not([role="tab"])')]) {
          if (!b.isConnected || b.disabled) continue;
          b.click();
          await fixture.whenStable();
          fixture.detectChanges();
        }
      }
    }
    // Keys in fields: typing in the notes changes nothing.
    const notes = el.querySelector('textarea');
    if (notes) {
      notes.value = 'changed';
      notes.dispatchEvent(new Event('input'));
    }
    await fixture.whenStable();
    expect(backend.writes()).toEqual([]);
    expect(log.append).not.toHaveBeenCalled();
    expect(campaigns.calls).toEqual([]);
    expect(document.querySelector('[role="alertdialog"], .cdk-dialog-container')).toBeNull();
  }, 60_000);

  it('death saves show at 0 Health but cannot be ticked or rolled', async () => {
    setup();
    const { el } = await render();
    const panel = el.querySelector('app-death-saves-panel')!;
    const boxes = [...panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes).toHaveLength(6);
    expect(boxes.every((b) => b.disabled)).toBe(true);
    expect(boxes.filter((b) => b.checked)).toHaveLength(3);
    // Only the fold button (local), no Roll.
    expect(panel.querySelector('button:not([aria-expanded])')).toBeNull();
  });

  it('shows the journal', async () => {
    setup();
    await log.append({
      kind: 'roll',
      text: 'Nerevar rolled 14',
      detail: null,
      flag: null,
      authorId: 'alice',
      characterId: 'char-1',
      characterName: 'Nerevar',
    });
    log.append.mockClear();
    const { fixture, el } = await render();
    const journal = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent!.trim().startsWith('Journal'),
    )!;
    journal.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Nerevar rolled 14');
  });

  it('words empty states for the DM, not the player', async () => {
    setup();
    backend.docs.set('char-1', character({ knownSpells: [] } as never));
    backend.items = [];
    const { fixture, el } = await render();
    let text = el.textContent!;
    for (let round = 0; round < 3; round++) {
      for (const tab of el.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
        tab.click();
        await fixture.whenStable();
        fixture.detectChanges();
        text += el.textContent!;
      }
    }
    text = text.replace(/\s+/g, ' ');
    expect(text).toContain('No items yet.');
    expect(text).toContain('No spells known yet.');
    expect(text).toContain('Nothing yet. Rolls, purchases');
    for (const player of [
      'your items',
      'Buy or add some',
      'Equip one in your inventory',
      'Your rolls',
      "You don't know any spells",
    ]) {
      expect(text).not.toContain(player);
    }
  });

  it('turns the sheet away once the character leaves the campaign', async () => {
    setup();
    const { fixture, el } = await render();
    backend.setDoc({ ...character(), campaignId: null } as never);
    fixture.detectChanges();
    expect(el.textContent).toContain("Another player's character");
    expect(el.textContent).toContain("isn't in your campaign");
    expect(el.querySelector('.viewing')).toBeNull();
    expect(el.querySelector('a.button')!.getAttribute('href')).toBe('/campaigns/camp-1');
  });

  it('still says "another player\'s character" to anyone else on the normal route', async () => {
    setup('mallory');
    const { el } = await render(null);
    expect(el.textContent).toContain("Another player's character");
    expect(el.textContent).toContain('belongs to another player');
  });
});
