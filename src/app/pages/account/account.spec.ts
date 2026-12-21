import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthBackend } from '../../core/auth-backend';
import { AuthService } from '../../core/auth.service';
import { AppUser } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { CustomItemBackend } from '../../services/custom-item-backend';
import { PreparedBackend } from '../../services/prepared-backend';
import { DELETION_NOW, RECENT_SIGN_IN_MS } from './account-deletion';
import { AccountPage } from './account';

const NOW = new Date('2026-12-08T12:00:00Z').getTime();
const alice: AppUser = {
  uid: 'alice',
  displayName: 'Alice',
  email: 'alice@example.com',
  emailVerified: true,
};

describe('AccountPage', () => {
  let fixture: ComponentFixture<AccountPage>;
  let el: HTMLElement;
  let authBackend: Record<string, ReturnType<typeof vi.fn>>;
  let characters: Record<string, ReturnType<typeof vi.fn>>;

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(AccountPage);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  function type(id: string, text: string): void {
    const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
  }
  const deleteButton = () =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Delete my account'),
    )!;

  beforeEach(() => {
    authBackend = {
      providerIds: vi.fn(() => ['password']),
      authTime: vi.fn(async () => new Date(NOW)),
      reauthenticateWithPassword: vi.fn(async () => {}),
      reauthenticateWithGoogle: vi.fn(async () => {}),
      deleteProfile: vi.fn(async () => {}),
      deleteCurrentUser: vi.fn(async () => {}),
    };
    characters = {
      listMine: vi.fn(async () => [{ id: 'c1' }, { id: 'c2' }]),
      deleteCharacter: vi.fn(async () => {}),
    };
    TestBed.configureTestingModule({
      imports: [AccountPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal(alice), clearUser: vi.fn() } },
        { provide: AuthBackend, useValue: authBackend },
        { provide: CharacterBackend, useValue: characters },
        {
          provide: CampaignBackend,
          useValue: { listMine: vi.fn(async () => []), deleteCampaign: vi.fn(async () => {}) },
        },
        { provide: PreparedBackend, useValue: { deleteAll: vi.fn(async () => {}) } },
        { provide: CustomItemBackend, useValue: { deleteAll: vi.fn(async () => {}) } },
        { provide: DELETION_NOW, useValue: () => NOW },
      ],
    });
  });

  it('shows the account and what deleting it removes', async () => {
    await render();
    expect(el.textContent).toContain('alice@example.com');
    expect(el.textContent).toContain('Email and password');
    expect(el.querySelector('.deleted')?.textContent?.replace(/\s+/g, ' ')).toContain(
      'Your 2 characters, drafts included, with their inventories',
    );
    expect(el.textContent).toContain("This can't be undone.");
  });

  it('enables "Delete my account" only once DELETE is typed', async () => {
    await render();
    expect(el.querySelector("label[for='delete-confirm']")?.textContent).toContain(
      'Type DELETE to confirm',
    );
    expect(deleteButton().disabled).toBe(true);
    type('delete-confirm', 'delete');
    await fixture.whenStable();
    expect(deleteButton().disabled).toBe(true);
    type('delete-confirm', 'DELETE');
    await fixture.whenStable();
    expect(deleteButton().disabled).toBe(false);

    deleteButton().click();
    await settle();
    expect(characters['deleteCharacter']).toHaveBeenCalledTimes(2);
    expect(authBackend['deleteCurrentUser']).toHaveBeenCalled();
  });

  it('asks for the password again after an old sign-in, then deletes', async () => {
    authBackend['authTime'].mockResolvedValueOnce(new Date(NOW - RECENT_SIGN_IN_MS - 1));
    await render();
    type('delete-confirm', 'DELETE');
    await fixture.whenStable();
    deleteButton().click();
    await settle();

    expect(el.querySelector('#reauth-heading')?.textContent).toContain('Sign in again');
    expect(document.activeElement?.id).toBe('reauth-password');
    expect(authBackend['deleteCurrentUser']).not.toHaveBeenCalled();

    type('reauth-password', 's3cret');
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('.reauth form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(authBackend['reauthenticateWithPassword']).toHaveBeenCalledWith('s3cret');
    expect(authBackend['deleteCurrentUser']).toHaveBeenCalled();
  });

  it('offers the Google popup to Google accounts', async () => {
    authBackend['providerIds'].mockReturnValue(['google.com']);
    authBackend['authTime'].mockResolvedValueOnce(new Date(NOW - RECENT_SIGN_IN_MS - 1));
    await render();
    expect(el.textContent).toContain('Google');
    type('delete-confirm', 'DELETE');
    await fixture.whenStable();
    deleteButton().click();
    await settle();

    expect(el.querySelector('#reauth-password')).toBeNull();
    const google = [...el.querySelectorAll<HTMLButtonElement>('.reauth button')].find((b) =>
      b.textContent?.includes('Sign in with Google'),
    )!;
    google.click();
    await settle();
    expect(authBackend['reauthenticateWithGoogle']).toHaveBeenCalled();
    expect(authBackend['deleteCurrentUser']).toHaveBeenCalled();
  });
});
