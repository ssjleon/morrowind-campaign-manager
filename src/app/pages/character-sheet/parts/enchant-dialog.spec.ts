import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { SpellsData } from '../../../models';
import { enchantFeatures } from '../../../rules/enchanting';
import { inventoryRows } from '../logic/items';
import { fullCatalog, item, sheetData } from '../logic/testing';
import { EnchantDialog, EnchantDialogData } from './enchant-dialog';

/** The enchanting dialog on its own: steps, disabled kinds, scaling and the plan it returns. */
describe('EnchantDialog', () => {
  const spells = (sheetData.spells as SpellsData).spells;
  const known = ['mothers-kiss', 'firebite', 'feather'].map((id) =>
    spells.find((s) => s.id === id)!,
  );

  function open(rowIds: string[]) {
    const close = vi.fn();
    const data: EnchantDialogData = {
      gemName: 'Common Soul Gem',
      soul: 100,
      rows: inventoryRows(
        rowIds.map((id) => item(id)),
        fullCatalog,
      ),
      spells: known,
      base: {
        gem: fullCatalog.get('common-soul-gem')!,
        gemDoc: item('common-soul-gem', { soul: 100 }),
        maker: { intMod: 3, proficiencyBonus: 2, proficientInEnchant: true },
        features: enchantFeatures([]),
      },
      checkBonus: 5,
    };
    TestBed.configureTestingModule({
      imports: [EnchantDialog],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(EnchantDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const next = async () => {
      (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, el, next, close };
  }

  it('walks a ring through the steps and returns the plan with the scaled spell and name', async () => {
    const { fixture, el, next, close } = open(['expensive-ring']);
    expect(el.textContent).toContain('Step 1 of 6: Item');
    await next();
    // Kind: Used is picked; Strikes and Constant are disabled with their reasons.
    expect(el.textContent).toContain('Strikes: weapons and ammunition only');
    expect(el.textContent).toContain('Constant needs a soul of 400 or more (this one is 100)');
    await next();
    // Spells: nothing picked yet, so Next explains why.
    expect(el.querySelector('#enchant-problem')?.textContent).toContain('Pick a spell you know');
    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = 'mothers-kiss';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await next();
    // Strength: 3d6 down to 2d6.
    const count = el.querySelector('select') as HTMLSelectElement;
    count.value = '2';
    count.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await next();
    const name = el.querySelector('#enchant-name') as HTMLInputElement;
    expect(name.value).toBe('Expensive Ring of Mother’s Kiss');
    name.value = 'Ring of Mending';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await next();
    expect(el.textContent).toContain('Cost per use');
    expect(el.textContent).toContain('22');
    expect(el.textContent).toContain('one hour of uninterrupted work out of combat');
    expect(el.textContent).toContain('d20 +5 against DC 12');
    await next();
    expect(close).toHaveBeenCalledWith({
      rowKey: expect.any(String),
      kind: 'used',
      spells: [{ spellId: 'mothers-kiss', magnitude: '2d6', duration: null }],
      name: 'Ring of Mending',
    });
  });

  it('makes Blank Parchment a scroll automatically', async () => {
    const { el, next } = open(['blank-parchment']);
    await next();
    const checked = el.querySelector('input[name="enchant-kind"]:checked')!.closest('label')!;
    expect(checked.textContent).toContain('Scroll (Cast Once)');
    expect(el.textContent).toContain('Blank parchment becomes a scroll');
  });
});
