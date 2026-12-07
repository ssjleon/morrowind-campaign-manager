import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { AuthService } from './core/auth.service';
import { AppUser } from './models';

describe('App', () => {
  const user = signal<AppUser | null | undefined>(undefined);

  beforeEach(async () => {
    user.set(undefined);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), { provide: AuthService, useValue: { user } }],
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

  it('shows no account links while the session is loading', async () => {
    const page = await render();
    expect(page.querySelector('nav')?.textContent?.trim()).toBe('');
  });

  it('offers sign-in when signed out', async () => {
    user.set(null);
    const page = await render();
    expect(page.querySelector('nav')?.textContent).toContain('Sign in');
  });

  it('shows the display name and sign-out when signed in', async () => {
    user.set({ uid: 'u1', displayName: 'Alice', email: 'alice@example.com' });
    const page = await render();
    const nav = page.querySelector('nav')?.textContent;
    expect(nav).toContain('Alice');
    expect(nav).toContain('Sign out');
  });
});
