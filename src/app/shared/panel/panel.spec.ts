import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { isCollapsed } from './collapse-memory';
import { Panel } from './panel';

@Component({
  imports: [Panel],
  template: `
    <app-panel heading="Skills" collapseKey="skills"><input value="typed" /></app-panel>
    <app-panel heading="Fixed"><p>Always here</p></app-panel>
  `,
})
class Host {}

describe('Panel with a collapseKey', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = [...el.querySelectorAll('button')];
    return { fixture, el, button: buttons[0], count: buttons.length };
  }

  it('folds the content away without destroying it, and remembers it', async () => {
    const { fixture, el, button, count } = await render();
    expect(count).toBe(1); // The panel without a key has no button.
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const body = el.querySelector<HTMLElement>('#' + button.getAttribute('aria-controls'))!;
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    expect(body.querySelector('input')).not.toBeNull();
    expect(isCollapsed('skills')).toBe(true);

    const again = await render();
    expect(again.button.getAttribute('aria-expanded')).toBe('false');
    again.button.click();
    expect(isCollapsed('skills')).toBe(false);
  });

  it('still folds when storage is blocked', async () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    const { fixture, button } = await render();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});
