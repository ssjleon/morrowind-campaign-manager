import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DiseaseEffect } from '../../models';
import { DICE_RANDOM } from '../../shared/dice-random';
import { CharacterSheetPage } from './character-sheet';
import { item, testCharacter, testOf } from './logic/testing';
import { sheetProviders } from './sheet-testing';

/** Diseases on the real sheet: the dialog, the save, the long rest, and the cures. */
describe('CharacterSheetPage, diseases', () => {
  let fakes: ReturnType<typeof sheetProviders>;
  let random: number;
  const choose = vi.fn(async (_: unknown): Promise<string | null> => null);

  async function render(character = testCharacter({ name: 'Nerevar' })) {
    localStorage.clear();
    fakes = sheetProviders();
    random = 0.1;
    choose.mockReset().mockResolvedValue(null);
    Object.assign(fakes.confirm, { choose });
    fakes.backend.docs.set('char-1', {
      ...character,
      knownSpells: ['rilms-cure', 'rilms-gift'].map((spellId) => ({ spellId, source: 'added' })),
    } as never);
    fakes.backend.items = [
      { ...item('cure-common-disease'), id: 'potion' },
      { ...item('cure-blight-disease'), id: 'blight' },
    ];
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: DICE_RANDOM, useValue: () => random },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const press = async (root: ParentNode, text: string) => {
      const b = [...root.querySelectorAll('button')].find((x) =>
        x.textContent!.trim().startsWith(text),
      );
      if (!b) throw new Error(`No button "${text}"`);
      b.click();
      for (let i = 0; i < 4; i++) await fixture.whenStable();
      fixture.detectChanges();
    };
    const fill = async (selector: string, value: string) => {
      const field = document.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
      await fixture.whenStable();
    };
    const list = () => el.querySelector('app-disease-list')!;
    const dialog = () => document.querySelector('app-disease-dialog')!;
    const add = async (id: string, dc = '') => {
      await press(list(), 'Add disease');
      await fill('#disease-kind', id);
      if (dc) await fill('#disease-dc', dc);
      await press(dialog(), dc ? 'Roll the save' : 'Add without');
    };
    return { fixture, el, press, fill, list, dialog, add };
  }

  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((c) => c.remove()));

  const texts = () => fakes.log.entries().map((e) => e.text);
  const potion = (el: HTMLElement) =>
    [...el.querySelectorAll('app-inventory-tab li')].find((r) =>
      r.textContent!.includes('Cure Common Disease'),
    )!;
  const intelligence = (el: HTMLElement) =>
    el.querySelectorAll('app-attributes-panel .attribute')[1].textContent!.replace(/\s+/g, ' ');

  it('a failed save offers "Catch", a success adds nothing; both are logged', async () => {
    const { press, list, add } = await render();
    await add('witbane', '11');
    const result = () => document.querySelector('app-roll-result-dialog')!;
    expect(result().textContent).toContain('Failure');
    expect(texts()[0]).toMatch(/^Endurance save against Witbane \(DC 11\).*, failure$/);
    expect(list().textContent).not.toContain('no symptoms yet');
    await press(result(), 'Catch Witbane');
    expect(list().textContent).toContain('Caught, no symptoms yet');
    expect(texts()[0]).toContain('Caught Witbane');
    await press(result(), 'Close');

    random = 0.95;
    await add('rotbone', '11');
    expect(result().textContent).toContain("Success – you don't catch Rotbone");
    expect(result().textContent).not.toContain('Catch Rotbone');
    expect(list().textContent).not.toContain('Rotbone');
  });

  it('long rest, drain, cured by a potion, and again by a spell', async () => {
    const { el, press, list, add } = await render();
    const before = intelligence(el);
    await add('witbane');
    await press(el, 'Long rest');
    expect(fakes.confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('symptoms of Witbane') }),
    );
    // d4 with 0.1 is 1.
    expect(intelligence(el)).toContain('−1 Witbane');
    expect(texts().find((t) => t.startsWith('Long rest'))).toContain('Witbane: Intelligence −1');

    await press(el, 'Inventory');
    await press(potion(el), 'Drink');
    const drunk = fakes.backend.commitInventory.mock.calls.at(-1)!;
    expect(drunk[1].playState!.effects).toEqual([]);
    expect(texts()[0]).toContain('cured of Witbane');
    expect(intelligence(el)).toBe(before);

    await add('witbane');
    await press(el, 'Long rest');
    expect(intelligence(el)).toContain('−1 Witbane');
    await press(el, 'Spells');
    const row = [...el.querySelectorAll('[app-spell-row]')].find((r) =>
      r.textContent!.includes('Rilm’s Cure'),
    )!;
    await press(row, 'Cast');
    expect(texts()[0]).toMatch(/^Cast Rilm’s Cure.*; cured of Witbane; maximum Magicka \d+ → \d+$/);
    expect(intelligence(el)).toBe(before);
    expect(list().textContent).not.toContain('Witbane');
  });

  it("Rilm's Gift asks who it is for; cancelling spends nothing", async () => {
    const { el, press, list, add } = await render(testOf('mage', 'high-elf', 9));
    await add('witbane');
    await press(el, 'Spells');
    const gift = [...el.querySelectorAll('[app-spell-row]')].find((r) =>
      r.textContent!.includes('Rilm’s Gift'),
    )!;
    const lines = texts().length;
    await press(gift, 'Cast');
    expect(choose).toHaveBeenCalledOnce();
    expect(texts()).toHaveLength(lines);
    choose.mockResolvedValue('other');
    await press(gift, 'Cast');
    expect(texts()[0]).toMatch(/^Cast Rilm’s Gift/);
    expect(list().textContent).toContain('Witbane');
    choose.mockResolvedValue('self');
    await press(gift, 'Cast');
    expect(texts()[0]).toContain('cured of Witbane');
  });

  it('Sanies Lupinus asks about the three days before the potion is drunk', async () => {
    const { el, press, list, add } = await render();
    await add('sanies-lupinus');
    await press(el, 'Inventory');
    await press(potion(el), 'Drink');
    expect(fakes.backend.commitInventory).not.toHaveBeenCalled();
    choose.mockResolvedValue('no');
    await press(potion(el), 'Drink');
    expect(fakes.backend.commitInventory).toHaveBeenCalledOnce();
    expect(list().textContent).toContain('Sanies Lupinus');
  });

  it('refuses in the dialog: missing attributes, a bad DC, immunity', async () => {
    const { press, fill, list, dialog } = await render(testOf('monk', 'imperial', 10));
    const error = () => dialog().querySelector('[role="alert"]')!.textContent;
    await press(list(), 'Add disease');
    await press(dialog(), 'Add without');
    expect(error()).toContain('Purity of Body');
    await fill('#disease-kind', 'ash-woe');
    await press(dialog(), 'Add without');
    expect(error()).toContain('two different attributes');
    await fill('#disease-attribute-0', 'luck');
    await fill('#disease-attribute-1', 'speed');
    await fill('#disease-dc', '99');
    await press(dialog(), 'Roll the save');
    expect(error()).toContain('1 to 40');
    await fill('#disease-dc', '');
    await press(dialog(), 'Add without');
    expect(document.querySelector('app-disease-dialog')).toBeNull();
    expect(list().textContent).toContain('Ash Woe');
  });

  it('"Mark as cured" logs what cured it', async () => {
    const { press, list, add } = await render();
    await add('corprus');
    await press(list(), 'Mark as cured');
    const { choices } = choose.mock.calls[0][0] as { choices: { id: string }[] };
    expect(choices.map((c) => c.id)).toEqual(['quest', 'mistake']);
    expect(list().textContent).toContain('Corprus');
    choose.mockResolvedValue('quest');
    await press(list(), 'Mark as cured');
    expect(list().textContent).not.toContain('Corprus');
    expect(texts()[0]).toBe('Cured of Corprus (The cure in the Main Quest)');
  });

  it('Indomitable on a failed save: the reroll offers Catch only when it fails again', async () => {
    const { press, list, add } = await render(testOf('warrior', 'imperial', 13));
    await add('witbane', '20');
    const result = () => document.querySelector('app-roll-result-dialog')!;
    expect(result().textContent).toContain('Reroll (Indomitable');
    random = 0.999;
    await press(result(), 'Reroll (Indomitable');
    expect(result().textContent).toContain("Success – you don't catch Witbane");
    expect((list().textContent!.match(/Witbane/g) ?? []).length).toBe(0);
  });

  it('the DM sees the same disease shape: effects hold it whole', async () => {
    const { fixture, el, press, add } = await render();
    await add('rotbone');
    await press(el, 'Long rest');
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 1100));
    const saved = fakes.backend.savePlayState.mock.calls.at(-1)![1].effects[0] as DiseaseEffect;
    expect(saved).toMatchObject({ target: 'disease', symptoms: true, drain: { strength: 1 } });
  });
});
