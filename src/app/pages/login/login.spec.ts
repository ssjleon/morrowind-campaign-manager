import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LoginPage } from './login';

describe('LoginPage: Forgot password', () => {
  let fixture: ComponentFixture<LoginPage>;
  let page: HTMLElement;
  const auth = { sendPasswordReset: vi.fn(async () => {}) };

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
