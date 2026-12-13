import { TestBed } from '@angular/core/testing';
import { InfoTip } from './info-tip';

describe('InfoTip', () => {
  async function render() {
    const fixture = TestBed.createComponent(InfoTip);
    fixture.componentRef.setInput('label', 'Strength');
    fixture.componentRef.setInput('text', 'Affects damage.');
    fixture.componentRef.setInput('extra', 'Skills: Axe.');
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    const send = async (event: Event, target: EventTarget = button) => {
      target.dispatchEvent(event);
      await fixture.whenStable();
    };
    return { fixture, button, send };
  }

  const pointer = (type: string, pointerType: string) =>
    Object.assign(new Event(type), { pointerType });
  const click = () => new MouseEvent('click', { bubbles: true });
  const bubble = () => document.querySelector('.bubble');
  const wait = () => new Promise((resolve) => setTimeout(resolve, 250));

  it('always describes the name for screen readers, outside its accessible name', async () => {
    const { fixture, button } = await render();
    const description = (fixture.nativeElement as HTMLElement).querySelector(
      '#' + button.getAttribute('aria-describedby'),
    ) as HTMLElement;
    expect(button.textContent?.trim()).toBe('Strength');
    expect(description.textContent).toBe('Affects damage. Skills: Axe.');
    expect(description.hidden).toBe(true);
    expect(bubble()).toBeNull();
  });

  it('opens on hover, stays while the pointer is on the text, and closes after leaving', async () => {
    const { fixture, send } = await render();
    await send(pointer('pointerenter', 'mouse'));
    expect(bubble()?.textContent).toContain('Affects damage.');

    await send(pointer('pointerleave', 'mouse'));
    await send(pointer('pointerenter', 'mouse'), bubble()!);
    await wait();
    await fixture.whenStable();
    expect(bubble()).not.toBeNull();

    await send(pointer('pointerleave', 'mouse'), bubble()!);
    await wait();
    await fixture.whenStable();
    expect(bubble()).toBeNull();
  });

  it('opens on keyboard focus; Escape and leaving close it', async () => {
    const { button, send } = await render();
    vi.spyOn(button, 'matches').mockReturnValue(true); // :focus-visible
    await send(new FocusEvent('focus'));
    expect(bubble()).not.toBeNull();
    await send(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    expect(bubble()).toBeNull();

    await send(new FocusEvent('focus'));
    expect(bubble()).not.toBeNull();
    await send(new FocusEvent('blur'));
    expect(bubble()).toBeNull();
  });

  it('a tap shows it, a second tap or a tap elsewhere hides it', async () => {
    const { send } = await render();
    await send(pointer('pointerenter', 'touch'));
    expect(bubble()).toBeNull();
    await send(click());
    await send(pointer('pointerleave', 'touch'));
    expect(bubble()).not.toBeNull();
    await send(click());
    expect(bubble()).toBeNull();

    await send(click());
    expect(bubble()).not.toBeNull();
    await send(click(), document.body);
    expect(bubble()).toBeNull();
  });
});
