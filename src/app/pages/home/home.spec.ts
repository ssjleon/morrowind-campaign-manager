import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { NoticeService } from '../../core/notice.service';
import { AppUser } from '../../models';
import { HomePage } from './home';

describe('HomePage', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal<AppUser | null>(null) } },
      ],
    }).compileComponents();
  });

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(HomePage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows a waiting notice once, e.g. after the account was deleted', async () => {
    TestBed.inject(NoticeService).show('Your account was deleted.');
    const first = await render();
    expect(first.querySelector('[role=status] .notice')?.textContent).toBe(
      'Your account was deleted.',
    );
    expect((await render()).querySelector('.notice')).toBeNull();
  });

  it('shows the app name as the main heading', async () => {
    expect((await render()).querySelector('h1')?.textContent).toContain(
      'Unofficial Morrowind Campaign Manager',
    );
  });

  it('puts its own illustration at the top of each action box', async () => {
    const actions = [...(await render()).querySelectorAll('a.action')];
    expect(actions.map((action) => action.firstElementChild?.tagName.toLowerCase())).toEqual([
      'app-character-illustration',
      'app-campaign-illustration',
      'app-join-illustration',
    ]);
  });

  it('hides the illustrations from screen readers', async () => {
    const svgs = [...(await render()).querySelectorAll('a.action svg')];
    expect(svgs).toHaveLength(3);
    for (const svg of svgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
    }
  });

  it('adds no text to the links, so the box text stays their accessible name', async () => {
    const first = (await render()).querySelector('a.action')!;
    expect(first.querySelector('svg')?.textContent?.trim()).toBe('');
    expect(first.querySelector('.action-label')?.textContent).toBe('Create a character');
  });
});
