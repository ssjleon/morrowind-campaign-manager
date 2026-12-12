import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { QuantityDialog, QuantityRequest } from './quantity-dialog';

describe('QuantityDialog', () => {
  const close = vi.fn();

  async function render(data: Partial<QuantityRequest> = {}) {
    close.mockClear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: { title: 'Sell Iron Arrow', max: 12, confirmLabel: 'Sell', ...data },
        },
        { provide: DialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(QuantityDialog);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('input')!;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
    const type = async (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    return { fixture, el, input, button, type };
  }

  it('starts at 1; Max fills in everything owned', async () => {
    const { fixture, input, button } = await render();
    expect(input.value).toBe('1');
    expect(input.min).toBe('1');
    expect(input.max).toBe('12');
    button('Max').click();
    await fixture.whenStable();
    expect(input.value).toBe('12');
    button('Sell').click();
    expect(close).toHaveBeenCalledWith(12);
  });

  it.each(['0', '13', '-1', '2.5', ''])('refuses "%s"', async (text) => {
    const { el, button, type } = await render();
    await type(text);
    expect(button('Sell').disabled).toBe(true);
    expect(el.textContent).toContain('Enter a whole number from 1 to 12');
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the result of the number, which can block it; Cancel gives null', async () => {
    const { el, button, type } = await render({
      result: (n) => (n < 2 ? { text: 'Too few', problem: true } : { text: `${n} gold` }),
    });
    expect(button('Sell').disabled).toBe(true);
    await type('3');
    expect(el.textContent).toContain('3 gold');
    expect(button('Sell').disabled).toBe(false);
    button('Cancel').click();
    expect(close).toHaveBeenCalledWith(null);
  });
});
