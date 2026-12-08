import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DevItemPicker } from '../../dev/dev-item-picker';
import { DEV_TOOLS_COMPONENT } from '../../dev/dev-tools-token';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { item, testCharacter } from './logic/testing';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

describe('CharacterSheetPage', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;

  function setup(devTools: unknown = null) {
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
        { provide: DEV_TOOLS_COMPONENT, useValue: devTools },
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

  it('shows equipped weapons as attacks', async () => {
    setup();
    backend.items = [
      item({ kind: 'weapon', weaponId: 'iron-dagger', quantity: 1, equipped: true }),
    ];
    const { el } = await render();
    expect(el.querySelector('app-attacks-panel')!.textContent).toContain('Iron Dagger');
  });

  describe('dev-only test items', () => {
    async function openInventory() {
      const { fixture, el } = await render();
      button(el, 'Inventory').click();
      await fixture.whenStable();
      return el.querySelector('app-inventory-tab')!;
    }

    it('are absent when there are no dev tools (production builds)', async () => {
      setup(null);
      const inventory = await openInventory();
      expect(inventory.textContent).toContain('Gold');
      expect(inventory.textContent).not.toContain('Dev only');
      expect(inventory.textContent).not.toContain('Add test item');
    });

    it('are shown in development builds', async () => {
      setup(DevItemPicker);
      const inventory = await openInventory();
      expect(inventory.textContent).toContain('Dev only: test items');
    });
  });
});
