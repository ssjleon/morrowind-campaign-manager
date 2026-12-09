import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { item, testCharacter } from './logic/testing';
import { FakeCombatLog, FakeSheetBackend, sheetProviders } from './sheet-testing';

describe('CharacterSheetPage', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;

  function setup() {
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

  it('puts Attacks right under Defense in the combat column', async () => {
    setup();
    const { el } = await render();
    const order = [
      ...el.querySelectorAll(
        'app-defense-panel, app-attacks-panel, app-effects-panel, app-conditions-panel',
      ),
    ].map((e) => e.tagName.toLowerCase());
    expect(order).toEqual([
      'app-defense-panel',
      'app-attacks-panel',
      'app-effects-panel',
      'app-conditions-panel',
    ]);
  });

  it('groups skills like the rules and shows the passives', async () => {
    setup();
    const { el } = await render();
    const skills = el.querySelector('app-skills-panel')!;
    expect([...skills.querySelectorAll('h3')].map((h) => h.textContent!.trim())).toEqual([
      'Combat skills',
      'Magic skills',
      'Additional skills',
    ]);
    expect(skills.textContent).toContain('Passive Perception');
    expect(skills.textContent).toContain('Bargaining');
  });

  it('adds and removes a condition, logged, and blocks acting while Stunned', async () => {
    setup();
    const { fixture, el } = await render();
    const panel = el.querySelector('app-conditions-panel')!;
    const select = panel.querySelector('select')!;
    select.value = 'stunned';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    button(panel, 'Add condition').click();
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
    expect(panel.textContent).toContain('No conditions.');
  });
});
