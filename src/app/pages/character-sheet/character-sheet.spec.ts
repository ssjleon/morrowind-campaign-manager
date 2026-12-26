import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { shieldTextLayout } from './parts/ac-shield-geometry';
import { historyTo, item, testCharacter, testOf } from './logic/testing';
import { RollModeDialogService } from './parts/roll-mode-dialog';
import { SheetStore } from './sheet-store';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

describe('CharacterSheetPage', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;

  function setup() {
    localStorage.clear();
    const fakes = sheetProviders();
    backend = fakes.backend;
    log = fakes.log;
    backend.docs.set('char-1', testCharacter({ name: 'Nerevar' }));
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        // Every d20 shows 14: 0.65 * 20 = 13, + 1.
        { provide: DICE_RANDOM, useValue: () => 0.65 },
      ],
    });
  }

  async function render(id = 'char-1') {
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', id);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;

  it('shows the loaded sheet', async () => {
    setup();
    const { el } = await render();
    expect(el.querySelector('h1')!.textContent).toContain('Nerevar');
    expect(el.textContent).toContain('High Elf');
    expect(el.textContent).toContain('Attributes');
    expect(el.textContent).toContain('Skills');
    expect(el.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it('shows the art, and colours class features but not race or birthsign ones', async () => {
    setup();
    const { fixture, el } = await render();
    const header = el.querySelector('app-sheet-header')!;
    expect(header.querySelector('img')!.getAttribute('src')).toBe(
      '/images/races/High_Elf_male.svg',
    );
    expect(header.querySelector('.class-mage')!.textContent).toContain('Mage');
    expect(el.querySelectorAll('app-attributes-panel img')).toHaveLength(8);
    expect(el.querySelectorAll('app-resources-panel img')).toHaveLength(3);

    button(el, 'Features').click();
    await fixture.whenStable();
    const entry = (name: string) =>
      [...el.querySelectorAll('app-features-tab .entry')].find(
        (e) => e.querySelector('.name')?.textContent === name,
      )!;
    expect(entry('Efficient Casting').classList).toContain('class-mage');
    expect(entry('Fay').classList).not.toContain('class-mage'); // The Mage, the birthsign
  });

  it('tells a Tongue who is not a Nord, until dismissed', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testOf('barbarian', 'high-elf', 3, {
        3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
      }),
    );
    const { fixture, el } = await render();
    expect(el.querySelector('.notice')!.textContent).toContain('Only Nords can be a Tongue.');
    button(el.querySelector('.notice')!, 'Dismiss').click();
    await fixture.whenStable();
    expect(el.querySelector('.notice')).toBeNull();
  });

  it('says when the character is not found', async () => {
    setup();
    const { el } = await render('nope');
    expect(el.textContent).toContain('Character not found');
  });

  it('applies damage typed in the Health field and logs it', async () => {
    setup();
    const { fixture, el } = await render();
    const health = el.querySelector('app-resources-panel section')!;
    const field = health.querySelector('input')!;
    field.value = '4';
    field.dispatchEvent(new Event('input'));
    button(health, 'Damage').click();
    await fixture.whenStable();
    expect(health.querySelector('[role="meter"]')!.getAttribute('aria-valuenow')).toBe('5');
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Took 4 damage: Health 9 → 5' }),
    );
  });

  describe('at 0 Health', () => {
    async function renderDown(successes = 0, failures = 0, random = 0.65) {
      setup();
      TestBed.overrideProvider(DICE_RANDOM, { useValue: () => random });
      backend.docs.set('char-1', {
        ...testCharacter({ name: 'Nerevar' }),
        resources: { health: 0, magicka: 32, fatigue: 11, hitDiceSpent: 0 },
        deathSaves: { successes, failures, massive: false },
      });
      const { fixture, el } = await render();
      const panel = el.querySelector('app-death-saves-panel')!;
      const ticked = () =>
        [...panel.querySelectorAll<HTMLInputElement>('input')].map((i) => i.checked);
      return { fixture, el, panel, ticked };
    }
    const dialog = () => document.querySelector('app-roll-result-dialog')!;

    it('hides Death Saves and the critical hit box above 0', async () => {
      setup();
      const { el } = await render();
      expect(el.querySelector('app-death-saves-panel')!.textContent!.trim()).toBe('');
      expect(el.querySelector('app-resources-panel')!.textContent).not.toContain('Critical hit');
    });

    it('ticks by hand and rolls into the right box', async () => {
      const { fixture, panel, ticked } = await renderDown();
      panel.querySelectorAll<HTMLInputElement>('input')[3].click();
      await fixture.whenStable();
      expect(ticked()).toEqual([false, false, false, true, false, false]);
      button(panel, 'Roll death save').click(); // 14
      await fixture.whenStable();
      expect(ticked()).toEqual([true, false, false, true, false, false]);
      expect(dialog().querySelector('.headline')!.textContent).toContain('Success');
      button(dialog(), 'Close').click();
      await fixture.whenStable();
      expect(log.append).toHaveBeenCalledTimes(2);
    });

    it('a natural 20 removes the panel and keeps the result', async () => {
      const { fixture, el, panel } = await renderDown(1, 2, 0.99);
      button(panel, 'Roll death save').click();
      await fixture.whenStable();
      expect(panel.textContent!.trim()).toBe('');
      expect(
        el.querySelector('app-resources-panel [role="meter"]')!.getAttribute('aria-valuenow'),
      ).toBe('1');
      expect(dialog().textContent).toContain('back with 1 Health');
      button(dialog(), 'Close').click();
      await fixture.whenStable();
    });

    it('adds two failures for a critical hit, then clears the box', async () => {
      const { fixture, el, ticked } = await renderDown();
      const health = el.querySelector('app-resources-panel section')!;
      const critical = health.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      critical.click();
      await fixture.whenStable();
      const field = health.querySelector<HTMLInputElement>('input[type="number"]')!;
      field.value = '4';
      field.dispatchEvent(new Event('input'));
      button(health, 'Damage').click();
      await fixture.whenStable();
      expect(ticked()).toEqual([false, false, false, true, true, false]);
      expect(critical.checked).toBe(false);
    });

    it('says Stable and Dead, and stops rolling', async () => {
      const { fixture, panel } = await renderDown(3, 0);
      expect(panel.textContent).toContain('Stable.');
      button(panel, 'Roll death save').click();
      await fixture.whenStable();
      expect(log.append).not.toHaveBeenCalled();
      panel.querySelectorAll<HTMLInputElement>('input')[5].click();
      await fixture.whenStable();
      expect(panel.textContent).toContain('Dead.');
    });
  });

  it('warns about massive damage on the result and in the Death Saves panel', async () => {
    setup();
    const { fixture, el } = await render();
    const health = el.querySelector('app-resources-panel section')!;
    const field = health.querySelector<HTMLInputElement>('input[type="number"]')!;
    field.value = '18';
    field.dispatchEvent(new Event('input'));
    button(health, 'Damage').click();
    await fixture.whenStable();
    expect(health.textContent).toContain('the DM decides');
    expect(el.querySelector('app-death-saves-panel .massive')!.textContent).toContain(
      'this is instant death',
    );
    expect(el.querySelectorAll('app-death-saves-panel input:checked')).toHaveLength(0);
  });

  it('rolls custom dice: only a journal line, kept in the popup for this visit', async () => {
    setup();
    const { fixture, el } = await render();
    const open = el.querySelector<HTMLButtonElement>('button[aria-label="Roll dice"]')!;
    const roller = () => document.querySelector('app-dice-roller-dialog')!;
    open.click();
    await fixture.whenStable();
    const d6 = [...roller().querySelectorAll<HTMLButtonElement>('.die')].find((b) =>
      b.textContent!.includes('d6'),
    )!;
    d6.click();
    d6.click();
    const modifier = roller().querySelector<HTMLInputElement>('.modifier')!;
    modifier.value = '1';
    modifier.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(d6.getAttribute('aria-pressed')).toBe('true');
    button(roller(), 'Roll 2d6 + 1').click();
    await fixture.whenStable();
    expect(log.append).toHaveBeenCalledTimes(1);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'roll', text: 'Custom roll: 2d6 + 1 → 4, 4 + 1 = 9' }),
    );
    expect(backend.savePlayState).not.toHaveBeenCalled();

    button(roller(), 'Close').click();
    await fixture.whenStable();
    expect(document.querySelector('app-dice-roller-dialog')).toBeNull();
    open.click();
    await fixture.whenStable();
    expect(roller().querySelector('.latest')!.textContent).toContain('2d6 + 1 → 4, 4 + 1 = 9');
    button(roller(), 'Clear rolls').click();
    await fixture.whenStable();
    expect(roller().querySelector('.latest')!.textContent!.trim()).toBe('');
    button(roller(), 'Close').click();
    await fixture.whenStable();
  });

  it('rolls a skill check with its breakdown and logs it', async () => {
    setup();
    const { fixture, el } = await render();
    const skills = el.querySelector('app-skills-panel')!;
    skills.querySelector<HTMLButtonElement>('app-roll-button button')!.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('d20 (14)');
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'roll', detail: expect.stringContaining('d20 (14)') }),
    );
  });

  it('Bound Dagger: replaces the weapon without touching the inventory, and gives it back', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testCharacter(
        { name: 'Nerevar' },
        { knownSpells: [{ spellId: 'bound-dagger', source: 'added' }] },
      ),
    );
    backend.items = [item('steel-dagger', { equipped: true })];
    const { fixture, el } = await render();
    const attacks = el.querySelector('app-attacks-panel')!;
    const text = () => attacks.textContent!;
    expect(text()).toContain('Steel Dagger');
    button(el, 'Spells').click();
    await fixture.whenStable();
    button(el.querySelector('app-spells-tab')!, 'Cast').click();
    await fixture.whenStable();
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Bound Dagger, 4 rounds') }),
    );
    button(document.querySelector('app-roll-results')!, 'Close').click();
    expect(text()).toContain('Bound Dagger');
    expect(text()).toContain('not a normal weapon');
    expect(text()).not.toContain('Steel Dagger');

    [...el.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((t) => t.textContent!.trim() === 'Inventory')!
      .click();
    await fixture.whenStable();
    const bound = el.querySelector('app-inventory-tab app-bound-equipment')!;
    expect(bound.textContent).toContain('Bound Dagger');
    expect(bound.textContent).toContain('Set aside until it ends: Steel Dagger');
    expect(bound.querySelectorAll('button')).toHaveLength(1);
    expect(el.querySelector('app-inventory-item')!.textContent).toContain(
      'set aside by Bound Dagger',
    );
    // No inventory document was written.
    expect(backend.commitInventory).not.toHaveBeenCalled();
    expect(backend.setEquipped).not.toHaveBeenCalled();

    button(bound, 'End spell').click();
    await fixture.whenStable();
    expect(text()).toContain('Steel Dagger');
    expect(text()).not.toContain('Bound Dagger');
    expect(bound.querySelector('li')).toBeNull();
  });

  it('casts Feather onto the load, adds a Burden by hand and removes each on its own', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testCharacter(
        { name: 'Nerevar' },
        { knownSpells: [{ spellId: 'feather', source: 'added' }] },
      ),
    );
    const { fixture, el } = await render();
    button(el, 'Spells').click();
    await fixture.whenStable();
    button(el.querySelector('app-spells-tab')!, 'Cast').click();
    await fixture.whenStable();
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Feather +20 lb, 10 rounds') }),
    );
    button(document.querySelector('app-roll-results')!, 'Close').click();
    [...el.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((t) => t.textContent!.trim() === 'Inventory')!
      .click();
    await fixture.whenStable();
    const load = el.querySelector('app-carry-weight')!;
    expect(load.textContent).toContain('Load: 0 / 295 lb · Light');
    expect(load.textContent).toContain('Strength (11 × 25) 275 + Feather 20 = 295 lb');

    button(load, 'Add Feather or Burden').click();
    await fixture.whenStable();
    const form = document.querySelector('app-carry-dialog')!;
    const type = (id: string, value: string) => {
      const field = form.querySelector<HTMLInputElement>(id)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    type('#carry-amount', '170');
    button(form, 'Add effect').click();
    await fixture.whenStable();
    expect(form.textContent).toContain('Name the source');
    type('#carry-source', 'Ogre');
    button(form, 'Add effect').click();
    await fixture.whenStable();
    expect(load.textContent).toContain('Load: 170 / 295 lb · Heavy');
    button(load, 'Remove').click();
    await fixture.whenStable();
    expect(load.textContent).toContain('Load: 170 / 275 lb · Heavy');
    button(load, 'Remove').click();
    await fixture.whenStable();
    expect(load.textContent).toContain('Load: 0 / 275 lb · Light');
    expect(load.querySelectorAll('.badge')).toHaveLength(0);
  });

  it('shows equipped weapons as attacks', async () => {
    setup();
    backend.items = [item('iron-dagger', { equipped: true })];
    const { el } = await render();
    expect(el.querySelector('app-attacks-panel')!.textContent).toContain('Iron Dagger');
  });

  it('shows each attribute modifier apart from its check bonus', async () => {
    setup();
    const { el } = await render();
    const first = el.querySelector('app-attributes-panel li')!;
    // Strength 11: modifier +0; the check adds Fresh +1.
    expect(first.querySelector('.mod')!.textContent).toContain('+0');
    expect(first.querySelector('app-roll-button')!.textContent).toContain('+1');
    expect(el.querySelector('app-attributes-panel .hint')!.textContent).toContain('Fresh +1');
  });

  it('explains every attribute and resource on its name', async () => {
    setup();
    const { el } = await render();
    const explanations = (selector: string) =>
      [...el.querySelectorAll(`${selector} app-info-tip`)].map((tip) => {
        const button = tip.querySelector('button')!;
        const text = tip.querySelector('#' + button.getAttribute('aria-describedby'))!.textContent;
        return `${button.textContent!.trim()}: ${text}`;
      });
    const attributes = explanations('app-attributes-panel');
    expect(attributes).toHaveLength(8);
    expect(attributes[0]).toContain('Strength: Affects physical damage dealt with heavy weapons');
    const pools = explanations('app-resources-panel');
    // The three pools, and what Regain gives.
    expect(pools).toHaveLength(4);
    expect(pools[3]).toContain('At the end of your turn: Base 1 + End');
    expect(pools[2]).toContain('Fatigue: Affects all actions performed by a character');
  });

  it('opens the combat column with Resources, then Attacks, effects and afflictions', async () => {
    setup();
    const { el } = await render();
    const order = [
      ...el.querySelectorAll(
        'app-resources-panel, app-attacks-panel, app-effects-panel, app-afflictions-panel',
      ),
    ].map((e) => e.tagName.toLowerCase());
    expect(order).toEqual([
      'app-resources-panel',
      'app-attacks-panel',
      'app-effects-panel',
      'app-afflictions-panel',
    ]);
    expect(el.querySelector('app-defense-panel')).toBeNull();
  });

  it('shows rests, AC, initiative, stats and the drawer buttons in the header, in that order', async () => {
    setup();
    const { fixture, el } = await render();
    const header = el.querySelector('app-sheet-header')!;
    const parts = [...header.querySelector('header')!.children].map((e) => e.classList[0]);
    expect(parts).toEqual(['identity', 'rests', 'defense', 'stats', 'session', 'save']);
    // The dice roller sits left of the hit dice and rests.
    expect([...header.querySelector('.rests')!.children].map((e) => e.tagName)).toEqual([
      'BUTTON',
      'APP-RESTS-CONTROL',
    ]);
    expect(header.querySelector('app-ac-shield')!.textContent).toContain('Armor class');
    expect(header.textContent).toContain('Fortify AC');
    // The fatigue band moved next to the Fatigue buttons.
    expect(header.querySelector('.stats')!.textContent).not.toContain('Fatigue');
    // The rests left the Resources panel.
    expect(el.querySelector('app-resources-panel')!.textContent).not.toContain('Short rest');

    header.querySelector<HTMLButtonElement>('app-roll-button button')!.click();
    await fixture.whenStable();
    expect(log.append).toHaveBeenCalledWith(expect.objectContaining({ kind: 'initiative' }));
  });

  it('places the AC number and label from the shield geometry', async () => {
    setup();
    const { el } = await render();
    const texts = el.querySelectorAll('app-ac-shield svg text');
    expect([...texts].map((t) => t.textContent!.trim())).toEqual([expect.any(String), 'AC']);
    const layout = shieldTextLayout();
    expect(Number(texts[0].getAttribute('y'))).toBeCloseTo(layout.number.y, 5);
    expect(Number(texts[1].getAttribute('y'))).toBeCloseTo(layout.caption.y, 5);
    expect(el.querySelector('app-ac-shield svg')!.getAttribute('viewBox')).toBe('0 0 120 140');
  });

  it('takes a short rest from the header, spending the chosen hit dice', async () => {
    setup();
    const { fixture, el } = await render();
    const rests = el.querySelector('app-rests-control')!;
    expect(rests.textContent).toContain('Hit dice');
    const select = rests.querySelector('select')!;
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    button(rests, 'Short rest').click();
    await fixture.whenStable();
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Short rest: spent 1 hit die') }),
    );
  });

  it('opens the drawers from the header, one at a time; Escape closes and refocuses', async () => {
    setup();
    const { fixture, el } = await render();
    const session = el.querySelector('app-sheet-header .session')!;
    const logButton = button(session, 'Journal');
    const initButton = button(session, 'Initiative');
    const logDrawer = el.querySelector<HTMLElement>('#drawer-log')!;
    const initDrawer = el.querySelector<HTMLElement>('#drawer-initiative')!;
    expect(logButton.getAttribute('aria-controls')).toBe('drawer-log');
    expect(logButton.getAttribute('aria-expanded')).toBe('false');
    expect(logDrawer.hidden).toBe(true);
    // No buttons docked to the screen edge any more.
    expect(
      el.querySelector('app-sheet-drawers button.toggle, app-sheet-drawers .toggles'),
    ).toBeNull();

    logButton.click();
    await fixture.whenStable();
    expect(logButton.getAttribute('aria-expanded')).toBe('true');
    expect(logDrawer.hidden).toBe(false);

    initButton.click();
    await fixture.whenStable();
    expect(logDrawer.hidden).toBe(true);
    expect(initDrawer.hidden).toBe(false);

    initButton.click();
    await fixture.whenStable();
    expect(initDrawer.hidden).toBe(true);

    logButton.click();
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(logDrawer.hidden).toBe(true);
    expect(document.activeElement).toBe(logButton);
  });

  it('counts new log entries on the Journal button', async () => {
    setup();
    const { fixture, el } = await render();
    const logButton = button(el.querySelector('app-sheet-header .session')!, 'Journal');
    expect(logButton.querySelector('.badge')).toBeNull();
    el.querySelector<HTMLButtonElement>('app-skills-panel app-roll-button button')!.click();
    await fixture.whenStable();
    expect(logButton.querySelector('.badge')!.textContent).toContain('1 new');
    logButton.click();
    await fixture.whenStable();
    expect(logButton.querySelector('.badge')).toBeNull();
  });

  it("shows the fatigue band, coloured, on the Fatigue buttons' row", async () => {
    setup();
    const { el } = await render();
    const fatigue = el.querySelectorAll('app-resources-panel section.pool')[2];
    const band = fatigue.querySelector('.controls .band')!;
    expect(band.textContent!.replace(/\s+/g, ' ')).toContain('Fresh (+1)');
    expect(band.classList).toContain('band-fresh');
    // Right after Fortify.
    expect(band.previousElementSibling!.textContent).toContain('Fortify');
  });

  it('shows one skill group at a time as tabs, with the passives above', async () => {
    setup();
    const { fixture, el } = await render();
    const skills = el.querySelector('app-skills-panel')!;
    const tabs = [...skills.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((t) => t.textContent!.trim())).toEqual(['Combat', 'Magic', 'Additional']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(skills.textContent).toContain('Passive Perception');
    expect(skills.textContent).toContain('Bargaining');
    expect(skills.textContent).toContain('Long Blade');
    expect(skills.textContent).not.toContain('Destruction');
    const passives = skills.querySelector('.passives')!;
    const tablist = skills.querySelector('[role="tablist"]')!;
    expect(
      passives.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Arrow keys move to the next tab and show it.
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(skills.textContent).toContain('Destruction');
    expect(skills.textContent).not.toContain('Long Blade');
    expect(skills.querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')).toBe(
      tabs[1].id,
    );
  });

  it('remembers the last skill and attribute tab per character', async () => {
    setup();
    const first = await render();
    const skillTab = [
      ...first.el.querySelectorAll<HTMLButtonElement>('app-skills-panel [role="tab"]'),
    ][2];
    skillTab.click();
    const savesTab = [
      ...first.el.querySelectorAll<HTMLButtonElement>('app-attributes-panel [role="tab"]'),
    ][1];
    savesTab.click();
    await first.fixture.whenStable();
    first.fixture.destroy();

    const again = await render();
    const selected = (selector: string) =>
      again.el.querySelector(`${selector} [role="tab"][aria-selected="true"]`)!.textContent!.trim();
    expect(selected('app-skills-panel')).toBe('Additional');
    expect(selected('app-attributes-panel')).toBe('Saving Throws');
    expect(again.el.querySelector('app-attributes-panel')!.textContent).toContain('Proficient');
  });

  const tabsOf = (root: ParentNode) => [
    ...root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  const tabText = (tab: Element) =>
    [...tab.childNodes]
      .filter((n) => n.nodeType !== Node.COMMENT_NODE)
      .filter((n) => !(n instanceof HTMLElement && n.classList.contains('visually-hidden')))
      .map((n) => n.textContent)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  const menuTabs = (el: HTMLElement) => tabsOf(el.querySelector('[aria-label="Menu"]')!);

  it('folds the Menu block as a whole and keeps the selected tab', async () => {
    setup();
    const { fixture, el } = await render();
    expect(menuTabs(el).map(tabText)).toEqual([
      'Spells',
      'Inventory',
      'Armory',
      'Features',
      'Notes',
    ]);
    // No fold button inside the tabs any more.
    expect(button(el, 'Spells')?.getAttribute('aria-expanded') ?? null).toBeNull();
    menuTabs(el)[3].click();
    await fixture.whenStable();

    const fold = [...el.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].find(
      (b) => b.textContent!.trim() === 'Menu',
    )!;
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fold.click();
    await fixture.whenStable();
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    const body = el.querySelector<HTMLElement>(`#${fold.getAttribute('aria-controls')}`)!;
    expect(body.hidden).toBe(true);
    expect(body.querySelector('[role="tablist"]')).not.toBeNull();
    expect(localStorage.getItem('sheet-collapsed:menu')).toBe('1');

    fold.click();
    await fixture.whenStable();
    expect(body.hidden).toBe(false);
    expect(menuTabs(el)[3].getAttribute('aria-selected')).toBe('true');
    expect(el.querySelector('app-features-tab')).not.toBeNull();
  });

  it('remembers the last Menu and Actions tab per character', async () => {
    setup();
    const first = await render();
    menuTabs(first.el)[4].click();
    tabsOf(first.el.querySelector('app-actions-block')!)
      .find((t) => tabText(t) === 'Exertions')!
      .click();
    await first.fixture.whenStable();
    first.fixture.destroy();

    const again = await render();
    expect(menuTabs(again.el)[4].getAttribute('aria-selected')).toBe('true');
    expect(again.el.querySelector('app-notes-tab')).not.toBeNull();
    const selected = again.el.querySelector(
      'app-actions-block [role="tab"][aria-selected="true"]',
    )!;
    expect(tabText(selected)).toBe('Exertions');
  });

  it('shows save DCs with their breakdown in Attacks, Features and Spells, and rolls bleeds', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testOf(
        'monk',
        'khajiit',
        17,
        { 3: { subclassId: 'clawdancer' } },
        {
          knownSpells: [{ spellId: 'lock', source: 'added' }],
        },
      ),
    );
    const { fixture, el } = await render();
    const tips = (root: Element) =>
      [...root.querySelectorAll('app-info-tip')].map((t) => {
        const b = t.querySelector('button')!;
        const text = t.querySelector('#' + b.getAttribute('aria-describedby'))!.textContent!;
        return `${b.textContent!.trim()} | ${text.trim()}`;
      });
    const attacks = el.querySelector('app-attacks-panel')!;
    const dc = /DC \d+ \| 8 \+ Prof 6 \+ Agi -?\d = \d+$/;
    for (const label of ['Stunning Strike', 'ends the bleeding', 'Pounce']) {
      expect(tips(attacks).find((t) => t.includes(label))).toMatch(dc);
    }
    // Three bleeds at once: three dice, their own journal line, no hit needed.
    const later = attacks.querySelector('app-later-damage')!;
    const three = [...later.querySelectorAll('button')].find((b) =>
      b.textContent!.trim().startsWith('3d6'),
    )!;
    three.click();
    await fixture.whenStable();
    expect(log.append.mock.lastCall![0]).toMatchObject({
      kind: 'roll',
      text: 'Rending Claws damage: 12', // three dice of 4
    });
    expect(tips(el.querySelector('app-spells-tab')!).join()).toMatch(/Lock level DC \d+ \| 8 \+/);
    menuTabs(el)[3].click();
    await fixture.whenStable();
    expect(tips(el.querySelector('app-features-tab')!).join()).toContain('Stunning Strike');
  });

  it('blocks from Features > Reactions and from Exertions, the same way', async () => {
    setup();
    backend.docs.set('char-1', testOf('warrior', 'imperial', 1));
    backend.items = [item('netch-leather-shield', { equipped: true })];
    const { fixture, el } = await render();
    menuTabs(el)[3].click();
    await fixture.whenStable();
    const tab = el.querySelector('app-features-tab')!;
    tabsOf(tab)
      .find((t) => tabText(t) === 'Reactions')!
      .click();
    await fixture.whenStable();
    const row = tab.querySelector('app-exertion-row')!;
    expect(row.textContent).toContain('1 fatigue');
    expect(row.textContent).toContain('equal or beat the attack roll: no damage');
    expect(el.querySelector('app-exertions-panel')!.textContent).toContain('equal or beat');
    row.querySelector('button')!.click();
    await fixture.whenStable();
    const lines = log.append.mock.calls.map(([e]) => (e as { text: string }).text);
    expect(lines.some((t) => t.includes('Block') && t.includes('1 fatigue'))).toBe(true);
    expect(lines.at(-1)).toMatch(/^Block roll/);
  });

  it('splits Features into sub-tabs, by keyboard, remembered; Shouts only for a shouter', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testOf('barbarian', 'nord', 3, {
        3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
      }),
    );
    const open = async () => {
      const { fixture, el } = await render();
      menuTabs(el)[3].click();
      await fixture.whenStable();
      const block = el.querySelector('app-features-tab')!;
      return { fixture, el, block, tabs: () => tabsOf(block) };
    };
    const first = await open();
    const names = first.tabs().map(tabText);
    expect(names).toContain('Toggles');
    expect(names.slice(-2)).toEqual(['Features & traits', 'Shouts']);
    first.tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    await first.fixture.whenStable();
    const visible = [...first.block.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter(
      (p) => !p.hidden,
    );
    expect(visible).toHaveLength(1);
    expect(visible[0].getAttribute('aria-labelledby')).toBe(first.tabs().at(-1)!.id);
    expect(visible[0].textContent).toContain('Three words');
    // The Actions block has its own Shouts tab: the Voice and the controls, without the texts.
    const actions = first.el.querySelector('app-actions-block')!;
    const shouts = tabsOf(actions).find((t) => tabText(t) === 'Shouts')!;
    shouts.click();
    await first.fixture.whenStable();
    const panel = actions.querySelector(`#${shouts.getAttribute('aria-controls')}`)!;
    expect(panel.textContent).toContain('Voice: ');
    expect(panel.querySelectorAll('app-shout-controls')).toHaveLength(2);
    expect(panel.textContent).not.toContain('Three words');
    expect(actions.querySelector('app-powers-panel app-shout-controls')).toBeNull();
    first.fixture.destroy();

    const again = await open();
    expect(again.tabs().at(-1)!.getAttribute('aria-selected')).toBe('true');
    again.fixture.destroy();
    // A Mage knows no shouts: no such tab, and the first one is shown instead.
    backend.docs.set('char-1', testCharacter());
    const mage = await open();
    expect(mage.tabs().map(tabText)).not.toContain('Shouts');
    expect(mage.tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(tabsOf(mage.el.querySelector('app-actions-block')!).map(tabText)).not.toContain(
      'Shouts',
    );
  });

  it('shows the combat blocks as Actions tabs, with arrow keys and counts', async () => {
    setup();
    localStorage.setItem('sheet-collapsed:attacks', '1');
    const { fixture, el } = await render();
    const block = el.querySelector('app-actions-block')!;
    // The old blocks' fold keys are gone.
    expect(localStorage.getItem('sheet-collapsed:attacks')).toBeNull();
    const tabs = () => tabsOf(block);
    const names = tabs().map(tabText);
    expect(names.slice(-4)).toEqual([
      'Attacks',
      'Exertions',
      'Fortify & toggles',
      'Effects & Afflictions',
    ]);
    // The tab list comes right after Resources.
    expect(el.querySelector('app-resources-panel')!.nextElementSibling).toBe(block);

    const visible = () =>
      [...block.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((p) => !p.hidden);
    expect(visible()).toHaveLength(1);
    expect(visible()[0].getAttribute('aria-labelledby')).toBe(tabs()[0].id);

    const last = tabs().length - 1;
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    await fixture.whenStable();
    expect(tabs()[last].getAttribute('aria-selected')).toBe('true');
    expect(visible()[0].querySelector('app-afflictions-panel')).not.toBeNull();
    expect(visible()[0].tabIndex).toBe(0);

    const panel = block.querySelector('app-afflictions-panel')!;
    const select = panel.querySelector('select')!;
    select.value = 'condition:blinded';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    panel.querySelector<HTMLButtonElement>('form.add button')!.click();
    await fixture.whenStable();
    expect(tabText(tabs()[last])).toBe('Effects & Afflictions 1');
    expect(tabs()[last].querySelector('.visually-hidden')!.textContent).toContain('1 active');
    // The strip under the header still shows it.
    expect(el.querySelector('app-affliction-strip')!.textContent).toContain('Blinded');
  });

  it('shows the attributes and the saving throws as two tabs', async () => {
    setup();
    const { fixture, el } = await render();
    const panel = el.querySelector('app-attributes-panel')!;
    const tabs = [...panel.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((t) => t.textContent!.trim())).toEqual(['Core Attributes', 'Saving Throws']);
    expect(panel.textContent).toContain('Score');
    expect(panel.querySelector('app-saves-list')).toBeNull();
    tabs[1].click();
    await fixture.whenStable();
    expect(panel.querySelector('app-saves-list')).not.toBeNull();
    expect(panel.textContent).not.toContain('Score');
    expect(panel.querySelector('app-saves-list app-roll-button')).not.toBeNull();
  });

  it('adds and removes a condition, logged, and blocks acting while Stunned', async () => {
    setup();
    const { fixture, el } = await render();
    const panel = el.querySelector('app-afflictions-panel')!;
    const select = panel.querySelector('select')!;
    select.value = 'condition:stunned';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    panel.querySelector<HTMLButtonElement>('form.add button')!.click();
    await fixture.whenStable();
    expect(panel.querySelector('.badges')!.textContent).toContain('Stunned');
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'condition', text: 'Gained a condition: Stunned' }),
    );

    el.querySelector<HTMLButtonElement>('app-skills-panel app-roll-button button')!.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain("Stunned: you can't act");

    panel.querySelector<HTMLButtonElement>('.remove')!.click();
    await fixture.whenStable();
    expect(panel.textContent).toContain('No effects or afflictions.');
  });

  it('shows the result of reading the last scroll in a dialog that stays after its row goes', async () => {
    setup();
    backend.items = [item('scroll-of-firebite')];
    const { fixture, el } = await render();
    const tab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (b) => b.textContent!.trim() === 'Inventory',
    )!;
    tab.click();
    await fixture.whenStable();
    button(el.querySelector('app-inventory-tab')!, 'Read').click();
    await fixture.whenStable();

    // The scroll is used up: its row is gone, the result is still shown.
    expect(el.querySelector('app-inventory-tab')!.textContent).not.toContain('Scroll of Firebite');
    const dialog = document.querySelector('app-roll-result-dialog')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('[role="alert"]')).not.toBeNull();
    const headline = dialog.querySelector('.headline')!;
    expect(headline.textContent).toContain('Success – you cast Firebite');
    expect(headline.classList).toContain('success');
    expect(dialog.textContent).toContain('d20 (14)');
    expect(dialog.textContent).toContain('against DC 10');
    expect(button(dialog, 'Roll to hit (+5)')).toBeDefined();

    button(dialog, 'Close').click();
    await fixture.whenStable();
    expect(document.querySelector('app-roll-result-dialog')).toBeNull();
  });

  it('rolls a Used enchantment, and overcharges it for dice twice (Overcharge Item)', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testCharacter(
        { name: 'Mira', classId: 'sorcerer' },
        { level: 11, levelHistory: historyTo(11, { 3: { subclassId: 'enchanter' } }) },
      ),
    );
    backend.items = [item('ring-of-fireball', { equipped: true })];
    const { fixture, el } = await render();
    const tab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (b) => b.textContent!.trim() === 'Inventory',
    )!;
    tab.click();
    await fixture.whenStable();
    const row = () =>
      [...el.querySelectorAll('app-inventory-item')].find((r) =>
        r.textContent!.includes('Ring of Fireball'),
      )!;

    // Every d8 shows 6 (0.65 * 8 = 5.2, + 1).
    button(row(), 'Use charge').click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('2d8 (6, 6) = 12');
    expect(document.body.textContent).toContain("Save DC 12 (the item's own).");

    button(row(), 'Overcharge…').click();
    await fixture.whenStable();
    button(row(), 'Roll dice twice').click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('4d8 (6, 6, 6, 6) = 24');
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Mira overcharged Ring of Fireball's enchantment, its dice rolled twice (2/5 uses left)",
      }),
    );
  });

  it('overcharges a strike on its damage roll: one extra use, the strike dice rolled twice', async () => {
    setup();
    backend.docs.set(
      'char-1',
      testCharacter(
        { name: 'Mira', classId: 'sorcerer' },
        { level: 11, levelHistory: historyTo(11, { 3: { subclassId: 'enchanter' } }) },
      ),
    );
    backend.items = [item('firebite-dagger', { equipped: true })];
    const { fixture, el } = await render();
    const panel = el.querySelector('app-attacks-panel')!;
    const select = [...panel.querySelectorAll('select')].find((s) =>
      s.closest('label')!.textContent!.includes('Overcharge the strike'),
    )!;
    select.value = 'dice';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    const damage = [...panel.querySelectorAll<HTMLButtonElement>('app-roll-button button')].find(
      (b) => !!b.getAttribute('aria-label')?.startsWith('Firebite Dagger damage'),
    )!;
    damage.click();
    await fixture.whenStable();
    // Every d4 shows 3 (0.65 * 4 = 2.6, + 1): the strike's 1d4 is rolled twice.
    expect(document.body.textContent).toContain(
      'Firebite Dagger strike 1d4 fire, rolled twice (Overcharge): 2d4 (3, 3) = 6',
    );
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Firebite Dagger strike (overcharged: its dice rolled twice): 1d4 fire, 8 of 10 uses left',
      }),
    );
    // Used up by that roll.
    expect(select.value).toBe('');
  });

  describe('durability in the Inventory', () => {
    const HAMMER = 'journeymans-armorers-hammer';

    async function inventory(items: ReturnType<typeof item>[]) {
      setup();
      backend.items = items;
      const { fixture, el } = await render();
      [...el.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find((b) => b.textContent!.trim() === 'Inventory')!
        .click();
      await fixture.whenStable();
      const row = (name: string) =>
        [...el.querySelectorAll('app-inventory-item')].find((r) =>
          r.querySelector('.name')!.textContent!.includes(name),
        )!;
      const click = async (root: ParentNode, text: string) => {
        button(root, text).click();
        await fixture.whenStable();
      };
      return { fixture, el, row, click };
    }

    it('Damage: Armor Eater and Disintegrate, then the item breaks and is unequipped', async () => {
      const { el, row, click } = await inventory([item('steel:cuirass', { durability: 150 })]);
      expect(row('Steel Cuirass').textContent).toContain('Durability 150 / 450');
      await click(row('Steel Cuirass'), 'Damage…');
      let dialog = document.querySelector('app-damage-dialog')!;
      await click(dialog, 'Armor Eater (100)');
      expect(dialog.textContent).toContain('50 / 450 left');
      await click(dialog, 'Damage');
      expect(backend.items[0].durability).toBe(50);

      await click(row('Steel Cuirass'), 'Damage…');
      dialog = document.querySelector('app-damage-dialog')!;
      // Every d10 shows 7 (0.65 * 10 = 6.5, + 1).
      await click(dialog, 'Disintegrate');
      expect(dialog.querySelector('input')!.value).toBe('140');
      expect(dialog.textContent).toContain('It breaks');
      await click(dialog, 'Damage');
      expect(backend.items[0].durability).toBe(0);
      expect(log.append.mock.calls.at(-1)![0].text).toContain('Disintegrate: (7 + 7) × 10');

      const broken = row('Steel Cuirass');
      expect(broken.textContent).toContain('Broken');
      expect(button(broken, 'Equip').getAttribute('aria-disabled')).toBe('true');
      await click(broken, 'Equip');
      expect(row('Steel Cuirass').textContent).toContain('Broken: repair it first');
      expect(el.querySelector('app-inventory-tab')).not.toBeNull();
    });

    it('Repair: the check × the multiplier comes back, one use goes, full hides the bar', async () => {
      const { row, click } = await inventory([
        item('steel:cuirass', { durability: 350 }),
        item(HAMMER),
      ]);
      await click(row('Steel Cuirass'), 'Repair…');
      const dialog = document.querySelector('app-repair-dialog')!;
      expect(dialog.textContent).toContain('Steel Cuirass: 350 / 450');
      expect(dialog.textContent).toContain('× 10, 20 of 20 uses: Journeyman');
      expect(dialog.textContent).not.toContain('short rest');
      await click(dialog, 'Roll Armorer check');
      const result = document.querySelector('app-roll-result-dialog')!;
      expect(result.textContent).toContain('100 durability restored');
      expect(result.textContent).toContain('d20 (14)');
      await click(result, 'Close');
      expect('durability' in backend.items[0]).toBe(false);
      expect(backend.items[1].usesSpent).toBe(1);
      expect(row('Steel Cuirass').textContent).not.toContain('Durability');
      expect(row("Journeyman's").textContent).toContain('19 of 20 uses left');
    });

    it('drinking the last potion and eating the last ingredient keep their results open', async () => {
      const { row, click } = await inventory([
        item('bargain-restore-health'),
        item('marshmerrow'),
      ]);
      for (const [name, action] of [
        ['Restore Health', 'Drink'],
        ['Marshmerrow', 'Eat'],
      ]) {
        await click(row(name), action);
        expect(row(name), name).toBeUndefined();
        const result = document.querySelector('app-roll-result-dialog')!;
        expect(result, name).not.toBeNull();
        expect(result.textContent).toContain(name);
        await click(result, 'Close');
        expect(document.querySelector('app-roll-result-dialog')).toBeNull();
      }
    });

    it('Brew potion says a mortar is missing, also with an empty bag', async () => {
      const { el } = await inventory([]);
      const tab = el.querySelector('app-inventory-tab')!;
      expect(tab.textContent).toContain('You need a Mortar and Pestle to brew');
      expect(tab.textContent).not.toContain('still loading');
    });

    it('a refusal on a row goes once the sheet changes', async () => {
      const { fixture, row, click } = await inventory([item('steel:cuirass', { durability: 350 })]);
      await click(row('Steel Cuirass'), 'Repair…');
      expect(row('Steel Cuirass').textContent).toContain('You need a repair tool');
      const store = fixture.debugElement.injector.get(SheetStore);
      store.apply({ state: { ...store.state()!, gold: 1 }, log: { kind: 'gold', text: 'x', detail: null, flag: null } });
      await fixture.whenStable();
      expect(row('Steel Cuirass').textContent).not.toContain('You need a repair tool');
    });

    it('cancelling the roll spends nothing; without a tool Repair says why', async () => {
      const { row, click } = await inventory([
        item('steel:cuirass', { durability: 350 }),
        item(HAMMER),
      ]);
      TestBed.inject(RollModeDialogService).ask = vi.fn(async () => null);
      await click(row('Steel Cuirass'), 'Repair…');
      await click(document.querySelector('app-repair-dialog')!, 'Roll Armorer check');
      expect(backend.commitInventory).not.toHaveBeenCalled();
      expect(document.querySelector('app-roll-result-dialog')).toBeNull();
      TestBed.resetTestingModule();

      const alone = await inventory([item('steel:cuirass', { durability: 350 })]);
      await alone.click(alone.row('Steel Cuirass'), 'Repair…');
      expect(alone.row('Steel Cuirass').textContent).toContain('You need a repair tool');
    });

    it('Smith: shows the cost, refuses without the gold, takes it and repairs', async () => {
      const { fixture, row, click } = await inventory([item('iron-longsword', { durability: 0 })]);
      const store = fixture.debugElement.injector.get(SheetStore);
      const gold = (amount: number) =>
        store.apply({
          state: { ...store.state()!, gold: amount },
          log: { kind: 'gold', text: 'x', detail: null, flag: null },
        });
      gold(5);
      await fixture.whenStable();
      await click(row('Iron Longsword'), 'Smith (10 gold)');
      expect(row('Iron Longsword').textContent).toContain('Not enough gold: costs 10, you have 5');
      gold(30);
      await fixture.whenStable();
      await click(row('Iron Longsword'), 'Smith (10 gold)');
      expect(store.state()!.gold).toBe(20);
      expect('durability' in backend.items[0]).toBe(false);
    });
  });
});
