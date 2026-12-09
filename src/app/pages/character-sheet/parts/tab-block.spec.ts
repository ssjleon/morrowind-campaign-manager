import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TabBlock } from './tab-block';
import { TabDef } from './tab-list';
import { rememberedTab, storeTab, tabMemoryKey } from './tab-memory';

const TABS: TabDef[] = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
];

@Component({
  imports: [TabBlock],
  template: `
    <app-tab-block #block prefix="test" label="Test tabs" [tabs]="tabs" [memoryKey]="memoryKey()">
      <p class="content">Showing {{ block.selected() }}</p>
    </app-tab-block>
  `,
})
class Host {
  readonly tabs = TABS;
  readonly memoryKey = signal<string | null>('sheet-tab:char-1:test');
}

describe('tab memory', () => {
  beforeEach(() => localStorage.clear());

  it('keys the memory by character and block', () => {
    expect(tabMemoryKey('char-1', 'skills')).toBe('sheet-tab:char-1:skills');
  });

  it('gives back a stored tab only if it still exists', () => {
    expect(rememberedTab('k', ['a', 'b'], 'a')).toBe('a');
    storeTab('k', 'b');
    expect(rememberedTab('k', ['a', 'b'], 'a')).toBe('b');
    storeTab('k', 'gone');
    expect(rememberedTab('k', ['a', 'b'], 'a')).toBe('a');
  });

  it('falls back when storage is blocked', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(rememberedTab('k', ['a', 'b'], 'a')).toBe('a');
    spy.mockRestore();
  });
});

describe('TabBlock', () => {
  beforeEach(() => localStorage.clear());

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const tabs = () => [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    return { fixture, el, tabs };
  }

  it('starts on the first tab, linked to its panel', async () => {
    const { el, tabs } = await render();
    expect(el.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Test tabs');
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs()[0].tabIndex).toBe(0);
    expect(tabs()[1].tabIndex).toBe(-1);
    const panel = el.querySelector('[role="tabpanel"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0].id);
    expect(tabs()[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.textContent).toContain('Showing a');
  });

  it('moves with the arrow keys, Home and End, and wraps around', async () => {
    const { fixture, el, tabs } = await render();
    const key = async (index: number, k: string) => {
      tabs()[index].dispatchEvent(new KeyboardEvent('keydown', { key: k }));
      await fixture.whenStable();
    };
    await key(0, 'ArrowLeft');
    expect(el.textContent).toContain('Showing c');
    expect(document.activeElement).toBe(tabs()[2]);
    await key(2, 'ArrowRight');
    expect(el.textContent).toContain('Showing a');
    await key(0, 'End');
    expect(el.textContent).toContain('Showing c');
    await key(2, 'Home');
    expect(el.textContent).toContain('Showing a');
  });

  it('remembers the chosen tab under its key', async () => {
    const first = await render();
    first.tabs()[1].click();
    await first.fixture.whenStable();
    expect(localStorage.getItem('sheet-tab:char-1:test')).toBe('b');
    first.fixture.destroy();

    const again = await render();
    expect(again.tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(again.el.textContent).toContain('Showing b');
  });

  it("doesn't overwrite the memory with the first tab before reading it", async () => {
    localStorage.setItem('sheet-tab:char-1:test', 'c');
    const { el } = await render();
    expect(el.textContent).toContain('Showing c');
    expect(localStorage.getItem('sheet-tab:char-1:test')).toBe('c');
  });
});
