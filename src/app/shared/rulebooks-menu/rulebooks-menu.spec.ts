/// <reference types="node" />
// Node's file functions, for the check against the real PDFs (specs run in Node).
import { readdirSync, statSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';
import { RULEBOOKS } from './rulebooks';
import { RulebooksMenu } from './rulebooks-menu';

describe('RulebooksMenu', () => {
  async function render() {
    const fixture = TestBed.createComponent(RulebooksMenu);
    const host = fixture.nativeElement as HTMLElement;
    document.body.append(host);
    await fixture.whenStable();
    const button = host.querySelector('button')!;
    const list = host.querySelector('ul')!;
    button.click();
    await fixture.whenStable();
    return { fixture, host, button, list };
  }

  it('opens a list of the five books as downloads with friendly names', async () => {
    const { button, list } = await render();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(list.hidden).toBe(false);
    const links = [...list.querySelectorAll('a')];
    expect(links.map((a) => a.querySelector('span')?.textContent)).toEqual([
      'Basic Rules',
      'Classes',
      'Spellbook',
      'Armory',
      'Bestiary',
    ]);
    expect(links[0].getAttribute('href')).toBe('/rulebooks/Morrowind_TTRPG_Basic_Rules.pdf');
    expect(links[0].getAttribute('download')).toBe('Morrowind TTRPG - Basic Rules.pdf');
  });

  it('closes on Escape and gives the focus back to the button', async () => {
    const { fixture, button, list } = await render();
    const link = list.querySelector('a')!;
    link.focus();
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('closes on a click outside', async () => {
    const { fixture, list } = await render();
    document.body.click();
    await fixture.whenStable();
    expect(list.hidden).toBe(true);
  });

  it('closes when the focus moves out of it', async () => {
    const { fixture, host, list } = await render();
    host.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
    await fixture.whenStable();
    expect(list.hidden).toBe(true);
  });

  // Fails after replacing a PDF whose size changed: update `size` in rulebooks.ts.
  it('lists exactly the PDFs in docs/rules, with their real sizes', () => {
    const files = readdirSync('docs/rules').filter((f) => f.endsWith('.pdf'));
    expect(RULEBOOKS.map((b) => b.file).sort()).toEqual(files.sort());
    for (const { file, size } of RULEBOOKS) {
      const megabytes = statSync(`docs/rules/${file}`).size / 1_000_000;
      expect(`${file}: ${size}`).toBe(`${file}: ${megabytes.toFixed(1)} MB`);
    }
  });
});
