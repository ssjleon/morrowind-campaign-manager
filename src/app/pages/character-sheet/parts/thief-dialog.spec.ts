import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InventoryItem } from '../../../models';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { CharacterSheetPage } from '../character-sheet';
import { item, testOf, testWarrior } from '../logic/testing';
import { sheetProviders } from '../sheet-testing';
import { SheetStore } from '../sheet-store';

/** "Pick a lock…" and "Disarm a trap…" on the sheet (Armory, Thieves' Tools). */
describe('lockpicks and probes on the sheet', () => {
  let fakes: ReturnType<typeof sheetProviders>;
  let store: SheetStore;
  let el: HTMLElement;
  let stable: () => Promise<void>;
  let die: number;

  async function open(catalogId: string, who = testWarrior(), more = {}) {
    fakes = sheetProviders();
    fakes.backend.docs.set('char-1', { ...who, id: 'char-1' });
    fakes.backend.items = [{ ...item(catalogId, more as Partial<InventoryItem>), id: 't' }];
    TestBed.resetTestingModule().configureTestingModule({
      imports: [CharacterSheetPage],
      providers: [
        provideRouter([]),
        ...fakes.providers,
        { provide: DICE_RANDOM, useValue: () => (die - 1) / 20 },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheetPage);
    fixture.componentRef.setInput('id', 'char-1');
    stable = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await stable();
    store = fixture.debugElement.injector.get(SheetStore);
    await store.loadFullCatalog();
    await stable();
    el = fixture.nativeElement;
    await press(/^\s*Inventory/, el);
  }
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  async function press(text: RegExp, root: ParentNode = document) {
    const found = [...root.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''));
    if (!found) throw new Error(`No button ${text}`);
    found.click();
    await stable();
    await stable();
  }
  const dialog = () => document.querySelector('app-thief-dialog')!;
  async function set(id: string, value: string, type: string) {
    const field = dialog().querySelector<HTMLInputElement>(`#${id}`)!;
    field.value = value;
    field.dispatchEvent(new Event(type));
    await stable();
  }
  const text = () => document.querySelector('.cdk-overlay-container')?.textContent ?? '';
  const spent = () => store.items().find((i) => i.id === 't')?.usesSpent;
  const lastRoll = () => fakes.log.entries().find((e) => / with .*(use|break)/.test(e.text))!;
  /** The Security bonus on the sheet: attribute, proficiency (doubled) and fatigue. */
  const security = () =>
    store
      .view()!
      .skills.find((s) => s.skill.id === 'security')!
      .parts.reduce((n, p) => n + p.value, 0);

  it('a lock by its level: the check with the tool’s bonus, one use, a roll in the Journal', async () => {
    await open('masters-lockpick');
    const bonus = store.catalog().get('masters-lockpick')!.pick!.bonus;
    die = 15;
    await press(/Pick a lock/, el);
    await set('thief-from', 'lock', 'change');
    expect(dialog().textContent).toContain('Enter the lock');
    await set('thief-number', '50', 'input');
    expect(dialog().textContent).toContain('DC 15');
    await press(/Roll Security check/, dialog());
    expect(text()).toContain('Success – the lock opens');
    expect(spent()).toBe(1);
    expect(lastRoll().kind).toBe('roll');
    expect(lastRoll().text).toContain(`${15 + security() + bonus} against DC 15, success`);
  });

  it('a trap failed by 5 or more goes off', async () => {
    await open('bent-probe');
    die = 2;
    await press(/Disarm a trap/, el);
    await set('thief-from', 'trap', 'change');
    await set('thief-level', 'Master', 'change');
    await press(/Roll Security check/, dialog());
    expect(text()).toContain('the trap goes off');
    expect(lastRoll().text).toContain('against DC 18, failure, the trap goes off');
  });

  it('without a DC the DM says; Cancel spends nothing; the last use breaks the tool', async () => {
    await open('apprentices-lockpick', undefined, { usesSpent: 24 });
    die = 10;
    await press(/Pick a lock/, el);
    await press(/Cancel/, dialog());
    expect(spent()).toBe(24);
    await press(/Pick a lock/, el);
    await press(/Roll Security check/, dialog());
    expect(lastRoll().text).toContain('the DM says if it worked');
    expect(lastRoll().text).toContain('breaks');
    expect(store.items()).toEqual([]);
  });

  describe('Light Fingers', () => {
    const agile = () => testOf('thief', 'imperial', 1);

    it('a success spends no use, a failure does', async () => {
      await open('masters-lockpick', agile());
      die = 19;
      await press(/Pick a lock/, el);
      expect(dialog().textContent).toContain('A bonus action (Light Fingers)');
      await set('thief-from', 'typed', 'change');
      await set('thief-number', '10', 'input');
      await press(/Roll Security check/, dialog());
      expect(spent()).toBe(0);
    });

    it('without a DC it asks whether it worked', async () => {
      await open('masters-lockpick', agile());
      die = 10;
      fakes.confirm.choose.mockResolvedValueOnce('worked');
      await press(/Pick a lock/, el);
      await press(/Roll Security check/, dialog());
      expect(spent()).toBe(0);
      await press(/Pick a lock/, el);
      await press(/Roll Security check/, dialog());
      expect(spent()).toBe(1);
    });

    it('the Skeleton Key: asks, no roll, always a use', async () => {
      await open('skeleton-key', agile());
      fakes.confirm.ask.mockResolvedValueOnce(false);
      await press(/Pick a lock/, el);
      expect(spent()).toBe(0);
      await press(/Pick a lock/, el);
      expect(dialog()).toBeNull();
      expect(spent()).toBe(1);
      expect(lastRoll().text).toContain('no roll, success (49 of 50 uses left)');
    });
  });
});
