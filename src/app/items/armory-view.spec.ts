import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { ArmoryPage } from '../pages/armory/armory';
import { sheetProviders } from '../pages/character-sheet/sheet-testing';
import { buildCatalog } from '../rules/catalog';
import { RulesDataService } from '../services/rules-data.service';
import { ArmoryDialogService } from './armory-dialog';

/** The DM's view-only Armory: the /armory page and the DM screen's dialog. */
describe('The view-only Armory', () => {
  const catalog = buildCatalog(
    weaponsJson as unknown as WeaponsData,
    armorJson as unknown as ArmorData,
    itemsJson as unknown as ItemsData,
  );
  let failing: boolean;

  beforeEach(() => {
    failing = false;
    const fakes = sheetProviders();
    const files: Record<string, unknown> = fakes.files;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...fakes.providers,
        {
          provide: RulesDataService,
          useValue: {
            load: (file: string) =>
              failing && file === 'items'
                ? throwError(() => new Error('offline'))
                : of(files[file]),
          },
        },
      ],
    });
  });
  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((e) => e.remove()));

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((done) => setTimeout(done));
      TestBed.tick();
    }
  };
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (root: ParentNode, name: string) =>
    [...root.querySelectorAll('button')].find((b) => text(b).startsWith(name))!;
  const count = (el: Element) => text(el.querySelector('.count'));
  const enter = async (field: HTMLInputElement | HTMLSelectElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const search = (el: Element, value: string) =>
    enter(el.querySelector<HTMLInputElement>('.search input')!, value);
  const select = (el: Element, label: string) =>
    [...el.querySelectorAll('.field')]
      .find((f) => text(f.querySelector('label')) === label)!
      .querySelector('select')!;

  async function page() {
    const fixture = TestBed.createComponent(ArmoryPage);
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists the whole catalog, 50 a page, with the intro', async () => {
    const el = await page();
    expect(text(el.querySelector('[role="heading"][aria-level="1"]'))).toBe('Armory');
    expect(text(el.querySelector('.intro'))).toBe(
      'Every item in the Armory, for planning. To give one to a player, use Give item on the campaign page or the DM screen.',
    );
    expect(catalog.length).toBeGreaterThan(500);
    expect(count(el)).toBe(`${catalog.length} results`);
    expect(el.querySelectorAll('.results .row').length).toBe(50);
  });

  it('searches and filters', async () => {
    const el = await page();
    await search(el, 'bargain restore health');
    expect(count(el)).toBe('1 result');
    button(el, 'Clear filters').click();
    await settle();
    await enter(select(el, 'Category'), 'weapon');
    const weapons = catalog.filter((e) => e.category === 'weapon');
    expect(count(el)).toBe(`${weapons.length} results`);
    await enter(select(el, 'Rarity'), 'artifact');
    const artifacts = weapons.filter((e) => e.rarity === 'artifact');
    expect(artifacts.length).toBeGreaterThan(0);
    expect(count(el)).toBe(`${artifacts.length} result${artifacts.length === 1 ? '' : 's'}`);
  });

  it('shows every ingredient effect, and the effect search finds them all', async () => {
    const el = await page();
    await search(el, 'hackle-lo leaf');
    el.querySelector<HTMLButtonElement>('.results .row')!.click();
    await settle();
    const details = text(el.querySelector('app-item-details'));
    for (const effect of ['Restore Fatigue', 'Paralyze', 'Water Breathing', 'Restore Luck']) {
      expect(details).toContain(effect);
    }
    expect(text(el)).not.toContain('???');
    expect(text(el)).toContain('Every effect is searched');
    button(el, 'Clear filters').click();
    await settle();
    await enter(el.querySelector<HTMLInputElement>('app-effect-search input')!, 'Water Breathing');
    const having = catalog.filter((e) => e.ingredientEffects?.includes('Water Breathing'));
    expect(having.length).toBeGreaterThan(1);
    expect(count(el)).toBe(`${having.length} results`);
  });

  it('has no action buttons in any category', async () => {
    const el = await page();
    const categories = [...select(el, 'Category').options].map((o) => o.value).filter(Boolean);
    expect(categories.length).toBeGreaterThan(5);
    for (const category of categories) {
      await enter(select(el, 'Category'), category);
      el.querySelector<HTMLButtonElement>('.results .row')!.click();
      await settle();
      expect(el.querySelector('app-item-details'), category).not.toBeNull();
      const others = [...el.querySelectorAll('button:not(.row)')]
        .filter((b) => !b.closest('app-info-tip'))
        .map(text)
        .filter((name) => !['Clear filters', 'Previous', 'Next'].includes(name));
      expect(others, category).toEqual([]);
      expect(el.querySelector('app-item-details :is(input, select, textarea)')).toBeNull();
    }
  });

  it('shows loading first', async () => {
    const fixture = TestBed.createComponent(ArmoryPage);
    fixture.detectChanges();
    expect(text(fixture.nativeElement)).toContain('Loading the Armory…');
    await settle();
    expect(text(fixture.nativeElement)).not.toContain('Loading the Armory…');
  });

  it('says when loading failed, and Retry loads it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing = true;
    const el = await page();
    expect(text(el.querySelector('[role="alert"]'))).toBe("Couldn't load the Armory.");
    failing = false;
    button(el, 'Retry').click();
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(count(el)).toBe(`${catalog.length} results`);
  });

  it('opens as a dialog; Escape closes it and focus goes back', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    TestBed.inject(ArmoryDialogService).open();
    await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe('armory-title');
    expect(count(dialog)).toBe(`${catalog.length} results`);
    expect(text(document.activeElement)).toBe('Close the Armory');
    // The CDK reads the old keyCode.
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    Object.defineProperty(escape, 'keyCode', { value: 27 });
    document.activeElement!.dispatchEvent(escape);
    await settle();
    expect(document.querySelector('app-armory-dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
