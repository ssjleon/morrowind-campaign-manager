import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CharacterSheetPage } from '../character-sheet';
import { testCharacter } from '../logic/testing';
import { sheetProviders } from '../sheet-testing';

describe('ResourcesPanel, Regain', () => {
  it('restores fatigue at 0, then says it is full; the breakdown is on the tip', async () => {
    localStorage.clear();
    const fakes = sheetProviders();
    fakes.backend.docs.set('char-1', {
      ...testCharacter({ name: 'Nerevar' }),
      resources: { health: 5, magicka: 5, fatigue: 0, hitDiceSpent: 0 },
    } as never);
    TestBed.configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [provideRouter([]), ...fakes.providers],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    await fixture.whenStable();
    fixture.detectChanges();
    const row = () => (fixture.nativeElement as HTMLElement).querySelector('.regain')!;
    const button = () => row().querySelector<HTMLButtonElement>('button.small')!;
    expect(row().textContent).toContain('Base 1 + End');
    expect(button().getAttribute('aria-disabled')).toBe('false');
    for (let i = 0; i < 20; i++) {
      button().click();
      await fixture.whenStable();
      fixture.detectChanges();
    }
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(row().textContent).toContain('Fatigue is already full');
    const lines = fakes.log.entries().filter((e) => e.text.startsWith('Regained'));
    expect(lines.at(-1)!.text).toMatch(/^Regained \d+ fatigue: 0 → \d+$/);
    expect(lines.length).toBeLessThan(20);
  });
});
