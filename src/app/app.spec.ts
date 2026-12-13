import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { AuthService } from './core/auth.service';
import { AppUser } from './models';

const alice: AppUser = {
  uid: 'u1',
  displayName: 'Alice',
  email: 'alice@example.com',
  emailVerified: true,
};

describe('App', () => {
  const user = signal<AppUser | null | undefined>(undefined);
  const fakeAuth = {
    user,
    needsVerification: computed(() => !!user() && !user()!.emailVerified),
    resendAvailableAt: signal(0),
  };

  beforeEach(async () => {
    user.set(undefined);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: fakeAuth },
      ],
    }).compileComponents();
  });

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the app name in the header', async () => {
    const page = await render();
    expect(page.querySelector('.brand')?.textContent).toContain(
      'Unofficial Morrowind Campaign Manager',
    );
  });

  it('shows the app icon before the name, inside the same home link, as decoration', async () => {
    const brand = (await render()).querySelector('a.brand')!;
    const icon = brand.firstElementChild as HTMLImageElement;
    expect(icon.tagName).toBe('IMG');
    expect(icon.getAttribute('src')).toBe('/favicon.svg');
    expect(icon.getAttribute('alt')).toBe('');
    expect(brand.textContent?.trim()).toBe('Unofficial Morrowind Campaign Manager');
  });

  it('shows only the public Rulebooks menu and Spellbook link while the session is loading', async () => {
    const page = await render();
    const items = [...page.querySelector('nav')!.children];
    expect(items.map((e) => e.tagName)).toEqual(['APP-RULEBOOKS-MENU', 'A']);
    expect(items[0].querySelector('button')?.textContent?.trim()).toBe('Rulebooks');
    expect(items[1].getAttribute('href')).toBe('/spellbook');
  });

  it('offers sign-in when signed out', async () => {
    user.set(null);
    const page = await render();
    expect(page.querySelector('nav')?.textContent).toContain('Sign in');
  });

  it('shows the display name and sign-out when signed in', async () => {
    user.set(alice);
    const page = await render();
    const nav = page.querySelector('nav')?.textContent;
    expect(nav).toContain('Alice');
    expect(nav).toContain('Sign out');
  });

  it('shows the verification banner to an unverified user', async () => {
    user.set({ ...alice, emailVerified: false });
    const banner = (await render()).querySelector('.verify-banner');
    expect(banner?.textContent).toContain('Verify your email to create characters and campaigns.');
    expect(banner?.textContent).toContain('Resend email');
    expect(banner?.textContent).toContain("I've verified");
  });

  it('shows no banner once the email is verified', async () => {
    user.set(alice);
    expect((await render()).querySelector('.verify-banner')).toBeNull();
  });

  it('shows the fan-project disclaimer in the footer', async () => {
    const footer = (await render()).querySelector('footer')?.textContent;
    expect(footer).toContain('Unofficial fan-made college project');
    expect(footer).toContain(
      'Not affiliated with or endorsed by Bethesda Softworks or ZeniMax Media',
    );
    expect(footer).toContain('trademarks of ZeniMax Media Inc.');
    expect(footer).toContain('in-game screenshots');
  });

  it('shows no background image on a route without background data', async () => {
    const page = await render();
    expect(page.querySelector('app-background')?.getAttribute('aria-hidden')).toBe('true');
    expect(page.querySelector('.background-layer')).toBeNull();
    TestBed.inject(HttpTestingController).expectNone('/backgrounds/manifest.json');
  });
});
