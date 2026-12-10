import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AppUser } from '../../models';
import { AuthService } from '../../core/auth.service';
import { FALLBACK_POLICY } from '../../core/password-policy';
import { LoginPage } from './login';

describe('LoginPage: password requirements', () => {
  let fixture: ComponentFixture<LoginPage>;
  let page: HTMLElement;
  let auth: {
    passwordPolicy: ReturnType<typeof vi.fn>;
    signUp: ReturnType<typeof vi.fn>;
    signIn: ReturnType<typeof vi.fn>;
    user: WritableSignal<AppUser | null | undefined>;
  };

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  function setField(id: string, value: string): void {
    const input = page.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  const submit = () => page.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const checklist = () =>
    [...page.querySelectorAll('#password-requirements li')].map((li) => ({
      text: li.textContent?.replace(/\s+/g, ' ').trim(),
      met: li.classList.contains('met'),
    }));

  beforeEach(async () => {
    auth = {
      passwordPolicy: vi.fn(async () => FALLBACK_POLICY),
      signUp: vi.fn(async () => {}),
      signIn: vi.fn(async () => {}),
      user: signal<AppUser | null | undefined>(null),
    };
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    fixture = TestBed.createComponent(LoginPage);
    page = fixture.nativeElement;
    await fixture.whenStable();
  });

  async function openSignUp(): Promise<void> {
    page.querySelector<HTMLButtonElement>('#tab-signUp')!.click();
    await settle();
    setField('login-displayName', 'Nerevar');
    setField('login-email', 'nerevar@example.com');
  }

  it('shows a live checklist on Create account and enables submit when all are met', async () => {
    await openSignUp();
    expect(auth.passwordPolicy).toHaveBeenCalledTimes(1);
    expect(checklist()).toEqual([
      { text: '• At least 8 characters (missing)', met: false },
      { text: '• An uppercase letter (A-Z) (missing)', met: false },
      { text: '• A lowercase letter (a-z) (missing)', met: false },
      { text: '• A number (0-9) (missing)', met: false },
    ]);
    expect(page.querySelector('#login-password')!.getAttribute('aria-describedby')).toContain(
      'password-requirements',
    );
    expect(submit().disabled).toBe(true);

    setField('login-password', 'moonsugar');
    await settle();
    expect(checklist().map((c) => c.met)).toEqual([true, false, true, false]);
    expect(checklist()[0].text).toBe('✓ At least 8 characters (done)');
    expect(submit().disabled).toBe(true);

    setField('login-password', 'Moonsugar7');
    await settle();
    expect(checklist().every((c) => c.met)).toBe(true);
    expect(submit().disabled).toBe(false);

    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(auth.signUp).toHaveBeenCalledWith('Nerevar', 'nerevar@example.com', 'Moonsugar7');
  });

  it('follows the policy from the Firebase console', async () => {
    auth.passwordPolicy.mockResolvedValue({ ...FALLBACK_POLICY, minLength: 12, special: true });
    await openSignUp();
    expect(checklist().map((c) => c.text)).toEqual([
      '• At least 12 characters (missing)',
      '• An uppercase letter (A-Z) (missing)',
      '• A lowercase letter (a-z) (missing)',
      '• A number (0-9) (missing)',
      '• A special character (missing)',
    ]);
  });

  it('says what is missing when Firebase refuses the password', async () => {
    await openSignUp();
    setField('login-password', 'Moonsugar7');
    await settle();
    // The policy changed in the console after the page read it.
    auth.passwordPolicy.mockResolvedValue({ ...FALLBACK_POLICY, special: true });
    auth.signUp.mockRejectedValueOnce({ code: 'auth/password-does-not-meet-requirements' });
    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(page.querySelector('.form-error')?.textContent).toContain(
      'Your password needs: a special character.',
    );
  });

  it('lets existing accounts sign in with a short, older password', async () => {
    expect(page.querySelector('#password-requirements')).toBeNull();
    setField('login-email', 'old@example.com');
    setField('login-password', 'abc');
    await settle();
    expect(submit().disabled).toBe(false);
    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(auth.signIn).toHaveBeenCalledWith('old@example.com', 'abc');
    expect(auth.passwordPolicy).not.toHaveBeenCalled();
  });
});

describe('LoginPage: Forgot password', () => {
  let fixture: ComponentFixture<LoginPage>;
  let page: HTMLElement;
  const auth = {
    sendPasswordReset: vi.fn(async () => {}),
    passwordPolicy: vi.fn(async () => FALLBACK_POLICY),
    user: signal<AppUser | null | undefined>(null),
  };

  /** Lets the async submit handler finish, then renders the result. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  function buttonWithText(text: string): HTMLButtonElement {
    const buttons = Array.from(page.querySelectorAll('button'));
    const button = buttons.find((b) => b.textContent?.trim() === text);
    if (!button) throw new Error(`No button "${text}"`);
    return button;
  }

  beforeEach(async () => {
    auth.sendPasswordReset.mockClear();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    fixture = TestBed.createComponent(LoginPage);
    page = fixture.nativeElement;
    await fixture.whenStable();

    // Open the reset view and send a reset for an address.
    buttonWithText('Forgot password?').click();
    await settle();
    const email = page.querySelector<HTMLInputElement>('#login-email')!;
    email.value = 'nobody@example.com';
    email.dispatchEvent(new Event('input'));
    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
  });

  it('shows a message that does not reveal whether the account exists', () => {
    expect(auth.sendPasswordReset).toHaveBeenCalledWith('nobody@example.com');
    const message = page.querySelector('.form-success')?.textContent;
    expect(message).toContain('If an account uses this email, a reset link is on its way.');
    expect(message).toContain('or create an account');
  });

  it('"Create an account" opens the Create account tab with the email kept', async () => {
    buttonWithText('Create an account').click();
    await settle();
    expect(page.querySelector('#tab-signUp')?.getAttribute('aria-selected')).toBe('true');
    expect(page.querySelector<HTMLInputElement>('#login-email')?.value).toBe('nobody@example.com');
    expect(page.querySelector('.form-success')).toBeNull();
  });
});

describe('LoginPage: already signed in', () => {
  const user: AppUser = {
    uid: 'u1',
    displayName: 'Nerevar',
    email: 'n@example.com',
    emailVerified: true,
  };

  async function create(current: AppUser | null | undefined) {
    const auth = {
      user: signal<AppUser | null | undefined>(current),
      passwordPolicy: vi.fn(async () => FALLBACK_POLICY),
    };
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    await fixture.whenStable();
    return { auth, navigate, fixture };
  }

  it('goes on to the dashboard when the session restores after the page opened', async () => {
    const { auth, navigate, fixture } = await create(undefined);
    expect(navigate).not.toHaveBeenCalled();
    auth.user.set(user);
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/dashboard');
  });

  it('stays while nobody is signed in', async () => {
    const { navigate } = await create(null);
    expect(navigate).not.toHaveBeenCalled();
  });
});
