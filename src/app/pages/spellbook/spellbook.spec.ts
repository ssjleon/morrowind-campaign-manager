import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import classesJson from '../../../../public/data/classes.json';
import spellsJson from '../../../../public/data/spells.json';
import { AuthService } from '../../core/auth.service';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { testCharacter, testWarrior } from '../character-sheet/logic/testing';
import { FakeCombatLog, FakeSheetBackend } from '../character-sheet/sheet-testing';
import { SpellbookPage } from './spellbook';

describe('SpellbookPage', () => {
  let backend: FakeSheetBackend;
  let log: FakeCombatLog;
  let user: ReturnType<typeof signal<unknown>>;

  function setup(signedIn: unknown = { uid: 'alice', emailVerified: true }) {
    backend = new FakeSheetBackend();
    log = new FakeCombatLog();
    backend.log = log;
    user = signal<unknown>(signedIn);
    // A level 1 High Elf Mage (9 starting spells) with 100 gold.
    backend.docs.set('char-1', testCharacter({ name: 'Manami' }, { gold: 100 }));
    const files: Record<string, unknown> = { spells: spellsJson, classes: classesJson };
    TestBed.configureTestingModule({
      imports: [SpellbookPage],
      providers: [
        provideRouter([]),
        { provide: CharacterBackend, useValue: backend },
        { provide: AuthService, useValue: { user } },
        { provide: RulesDataService, useValue: { load: (file: string) => of(files[file]) } },
      ],
    });
  }

  async function render(character?: string) {
    const fixture = TestBed.createComponent(SpellbookPage);
    if (character) fixture.componentRef.setInput('character', character);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el };
  }

  async function search(fixture: { whenStable(): Promise<void> }, el: HTMLElement, text: string) {
    const field = el.querySelector<HTMLInputElement>('#spell-search')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  /** Finds the spell's row and opens its Description. */
  async function openSpell(
    fixture: { whenStable(): Promise<void> },
    el: HTMLElement,
    name: string,
  ) {
    await search(fixture, el, name);
    const row = [...el.querySelectorAll<HTMLElement>('li[app-spell-row]')].find(
      (r) => r.querySelector('.name')!.textContent!.trim() === name,
    )!;
    const details = row.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    await fixture.whenStable();
    return row;
  }

  const buttonIn = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;

  it('lists every spell, 50 per page, signed out too', async () => {
    setup(null);
    const { fixture, el } = await render();
    expect(el.querySelector('.count')!.textContent).toContain('201 spells');
    expect(el.querySelectorAll('.results > li')).toHaveLength(50);
    expect(el.textContent).toContain('Page 1 of 5');
    buttonIn(el, 'Next').click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Page 2 of 5');
    // No Buy or Add without a character.
    const details = await openSpell(fixture, el, 'Firebite');
    expect(details.querySelector('.school-label')!.textContent).toContain('Destruction');
    expect(details.classList).toContain('school-destruction');
    expect(details.querySelector('.learn')).toBeNull();
    expect(details.querySelector('.price')!.textContent).toContain('gold');
  });

  it('filters by school and level, and sorts by price', async () => {
    setup(null);
    const { fixture, el } = await render();
    const select = (id: string, value: string) => {
      const s = el.querySelector<HTMLSelectElement>(id)!;
      s.value = value;
      s.dispatchEvent(new Event('change'));
    };
    select('#spell-school', 'Destruction');
    select('#spell-level', 'Master');
    await fixture.whenStable();
    expect([...el.querySelectorAll('.line .name')].map((n) => n.textContent!.trim())).toEqual([
      'God’s Frost',
    ]);
    buttonIn(el, 'Clear filters').click();
    select('#spell-sort', 'price');
    await fixture.whenStable();
    const prices = [...el.querySelectorAll('.line .price')].map((n) => parseInt(n.textContent!));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    // By price: one list, no school headings, each row still names its school.
    expect(el.querySelector('h2.school')).toBeNull();
    expect(el.querySelectorAll('.results')).toHaveLength(1);
    expect(el.querySelectorAll('.results .school-label')).toHaveLength(50);
  });

  it('asks signed-out visitors to sign in to learn for a character', async () => {
    setup(null);
    const { el } = await render('char-1');
    expect(el.textContent).toContain('to learn spells for your character');
    expect(backend.get).not.toHaveBeenCalled();
  });

  it("only browses another player's character", async () => {
    setup({ uid: 'bob', emailVerified: true });
    const { el } = await render('char-1');
    expect(el.textContent).toContain("isn't yours");
    expect(el.querySelector('.learner')).toBeNull();
  });

  it('shows Known for spells the character has', async () => {
    setup();
    const { fixture, el } = await render('char-1');
    expect(el.querySelector('.learner')!.textContent).toContain('Manami');
    expect(el.querySelector('.learner')!.textContent).toContain('100 gold');
    // Firebite is one of the Mage's starting spells.
    const details = await openSpell(fixture, el, 'Firebite');
    expect(details.querySelector('.known')!.textContent).toContain('starting spell');
    expect(details.textContent).not.toContain('Buy (');
    expect(details.querySelector('.line .badge')!.textContent).toContain('Known');
  });

  it('buys a spell in one batch: known spells, gold and the log', async () => {
    setup();
    const { fixture, el } = await render('char-1');
    const details = await openSpell(fixture, el, 'Fleabite');
    buttonIn(details, 'Buy (40 gold)').click();
    await fixture.whenStable();

    expect(backend.learnSpell).toHaveBeenCalledTimes(1);
    const [id, state, entry] = backend.learnSpell.mock.calls[0];
    expect(id).toBe('char-1');
    expect(state.gold).toBe(60);
    expect(state.knownSpells.at(-1)).toEqual({
      spellId: 'fleabite',
      source: 'bought',
      pricePaid: 40,
    });
    expect(entry.path).toEqual(['characters', 'char-1', 'log']);
    expect(entry.entry).toMatchObject({
      kind: 'spell',
      text: 'Manami learned Fleabite (bought, 40 gold)',
      authorId: 'alice',
      characterId: 'char-1',
    });
    expect(el.querySelector('.learner')!.textContent).toContain('60 gold');
    expect(details.querySelector('.known')!.textContent).toContain('bought for 40 gold');
  });

  it('adds a spell for free', async () => {
    setup();
    const { fixture, el } = await render('char-1');
    const details = await openSpell(fixture, el, 'Fleabite');
    buttonIn(details, 'Add (free)').click();
    await fixture.whenStable();
    const [, state, entry] = backend.learnSpell.mock.calls[0];
    expect(state.gold).toBe(100);
    expect(state.knownSpells.at(-1)).toEqual({ spellId: 'fleabite', source: 'added' });
    expect(entry.entry.text).toBe('Manami learned Fleabite (added, free)');
  });

  it('disables Buy with the reason when gold is short, Add still works', async () => {
    setup();
    backend.docs.set('char-1', testCharacter({ name: 'Manami' }, { gold: 10 }));
    const { fixture, el } = await render('char-1');
    const details = await openSpell(fixture, el, 'Fleabite');
    const buy = buttonIn(details, 'Buy');
    expect(buy.getAttribute('aria-disabled')).toBe('true');
    const why = details.querySelector(`#${buy.getAttribute('aria-describedby')}`)!;
    expect(why.textContent).toContain('Not enough gold: costs 40, you have 10');
    buy.click();
    await fixture.whenStable();
    expect(backend.learnSpell).not.toHaveBeenCalled();
    expect(buttonIn(details, 'Add').getAttribute('aria-disabled')).toBe('false');
  });

  it('disables both with the canLearn reason', async () => {
    setup();
    const { fixture, el } = await render('char-1');
    // Evil Eye: Apprentice Destruction; a level 1 Mage needs level 3.
    const details = await openSpell(fixture, el, 'Evil Eye');
    expect(buttonIn(details, 'Buy').getAttribute('aria-disabled')).toBe('true');
    expect(buttonIn(details, 'Add').getAttribute('aria-disabled')).toBe('true');
    expect(details.querySelector('.why')!.textContent).toContain(
      'Apprentice Destruction spells need class level 3 (Full caster track)',
    );
  });

  it('notes that spells outside your schools are cast without proficiency', async () => {
    setup();
    backend.docs.set('char-1', testWarrior({ name: 'Manami', gold: 100 }));
    const { fixture, el } = await render('char-1');
    const details = await openSpell(fixture, el, 'Fleabite');
    expect(details.querySelector('.note')!.textContent).toContain(
      'cast without your proficiency bonus',
    );
  });

  it('shows the error and keeps the gold when the write fails', async () => {
    setup();
    backend.failLearn = Object.assign(new Error('denied'), { code: 'permission-denied' });
    const { fixture, el } = await render('char-1');
    const details = await openSpell(fixture, el, 'Fleabite');
    buttonIn(details, 'Buy').click();
    await fixture.whenStable();
    expect(details.querySelector('[role="alert"]')!.textContent).toContain(
      "Couldn't learn Fleabite",
    );
    expect(el.querySelector('.learner')!.textContent).toContain('100 gold');
    expect(details.querySelector('.known')).toBeNull();
  });

  it('groups by school under headings when sorted by name', async () => {
    setup(null);
    const { el } = await render();
    const headings = [...el.querySelectorAll('h2.school')];
    expect(headings[0].textContent).toContain('Alteration');
    expect(headings[0].classList).toContain('school-alteration');
    const rows = [...el.querySelectorAll('li[app-spell-row]')];
    expect(
      rows.every((r) =>
        r.classList.contains(
          'school-' + r.querySelector('.school-label')!.textContent!.trim().toLowerCase(),
        ),
      ),
    ).toBe(true);
    // Row 1: name, cost and the price column; row 2: the facts.
    const first = rows[0];
    expect([...first.querySelector('.line')!.children].map((c) => c.className)).toEqual([
      'name',
      'cost',
      'actions',
    ]);
    expect(first.querySelector('.facts')!.textContent).toMatch(/Novice|Apprentice|Journeyman/);
  });

  it('opens the description when a disabled Buy is pressed, to show why', async () => {
    setup();
    backend.docs.set('char-1', testCharacter({ name: 'Manami' }, { gold: 10 }));
    const { fixture, el } = await render('char-1');
    await search(fixture, el, 'Fleabite');
    const row = el.querySelector<HTMLElement>('li[app-spell-row]')!;
    expect(row.querySelector('details')!.open).toBe(false);
    buttonIn(row, 'Buy (40 gold)').click();
    await fixture.whenStable();
    expect(row.querySelector('details')!.open).toBe(true);
    expect(backend.learnSpell).not.toHaveBeenCalled();
  });
});
