import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { safeReturnUrl } from '../../core/auth.guard';
import { authErrorCode, authErrorMessage } from '../../core/auth-errors';
import { AuthService, DISPLAY_NAME_MAX } from '../../core/auth.service';
import {
  checkPassword,
  FALLBACK_POLICY,
  missingRequirements,
  PasswordPolicy,
} from '../../core/password-policy';
import { Panel } from '../../shared/panel/panel';

/** 'reset' is the "Forgot password?" view, shown under the Sign in tab. */
type Mode = 'signIn' | 'signUp' | 'reset';
type Tab = 'signIn' | 'signUp';
type FieldName = 'displayName' | 'email' | 'password';

const TEXT: Record<Mode, { heading: string; submit: string; busy: string }> = {
  signIn: { heading: 'Sign in', submit: 'Sign in', busy: 'Signing in…' },
  signUp: { heading: 'Create account', submit: 'Create account', busy: 'Creating account…' },
  reset: { heading: 'Reset password', submit: 'Send reset link', busy: 'Sending…' },
};

/**
 * Sign in or create an account, then go on to ?returnUrl (set by authGuard).
 *
 * Uses a reactive form: the form's fields and validators are declared in TypeScript
 * (`form` below) and bound in the template with [formGroup] / formControlName.
 */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, Panel],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly returnUrl = inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl');

  protected readonly mode = signal<Mode>('signIn');
  protected readonly tab = computed<Tab>(() => (this.mode() === 'signUp' ? 'signUp' : 'signIn'));
  protected readonly text = computed(() => TEXT[this.mode()]);
  protected readonly resetSent = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly submitted = signal(false);
  protected readonly maxName = DISPLAY_NAME_MAX;

  protected readonly form = inject(NonNullableFormBuilder).group({
    displayName: [
      { value: '', disabled: true }, // only used when creating an account
      [Validators.required, Validators.maxLength(DISPLAY_NAME_MAX), Validators.pattern(/\S/)],
    ],
    email: ['', [Validators.required, Validators.email]],
    // Sign in accepts any password, so accounts made before the policy still work. New
    // passwords are checked against the policy (the checklist below).
    password: ['', [Validators.required]],
  });

  /**
   * The password requirements for new accounts. Starts as the fallback and is replaced by
   * the console's policy the first time the Create account tab opens.
   */
  protected readonly policy = signal<PasswordPolicy>(FALLBACK_POLICY);
  private policyLoaded = false;
  /** The password field as a signal, so the checklist updates on every key. */
  private readonly password = toSignal(this.form.controls.password.valueChanges, {
    initialValue: '',
  });
  protected readonly checks = computed(() => checkPassword(this.password(), this.policy()));
  protected readonly passwordOk = computed(() => this.checks().every((c) => c.met));

  /** Set once the page navigates on, so it only navigates once. */
  private leaving = false;

  constructor() {
    // guestGuard keeps signed-in users away from /login, but the session can also finish
    // restoring (or a sign-in can happen in another tab) while the page is open. An
    // effect re-runs whenever a signal it reads changes, so this leaves the page as soon
    // as someone is signed in. While a sign-in or sign-up is still running (busy), run()
    // goes on itself when it has finished.
    effect(() => {
      if (this.auth.user() && !this.busy()) void this.goOn();
    });
  }

  private async goOn(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    await this.router.navigateByUrl(safeReturnUrl(this.returnUrl));
  }

  protected setMode(mode: Mode): void {
    const leavingReset = this.mode() === 'reset';
    this.mode.set(mode);
    this.error.set(null);
    this.submitted.set(false);
    this.resetSent.set(false);
    // Disabled controls are left out of validation, so each view checks only its own fields.
    const { displayName, password } = this.form.controls;
    if (mode === 'signUp') {
      displayName.enable();
      if (!this.policyLoaded) void this.loadPolicy();
    } else {
      displayName.disable();
    }
    if (mode === 'reset') password.disable();
    else password.enable();
    // The Forgot password / Back buttons disappear, so put the focus somewhere sensible.
    if (mode === 'reset' || leavingReset) {
      setTimeout(() => document.getElementById('login-email')?.focus());
    }
  }

  /** Arrow keys move between the two tabs, as in any tab list. */
  protected onTabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: Mode =
      event.key === 'Home' ? 'signIn' : event.key === 'End' ? 'signUp' : this.otherMode();
    this.setMode(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  private otherMode(): Mode {
    return this.tab() === 'signIn' ? 'signUp' : 'signIn';
  }

  /** True when the field's error message should be shown. */
  protected showError(field: FieldName): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.submitted());
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }
    // The submit button is disabled until then; this also covers pressing Enter.
    if (this.mode() === 'signUp' && !this.passwordOk()) {
      document.getElementById('login-password')?.focus();
      return;
    }

    const { displayName, email, password } = this.form.getRawValue();
    if (this.mode() === 'reset') {
      await this.sendReset(email);
      return;
    }
    await this.run(() =>
      this.mode() === 'signIn'
        ? this.auth.signIn(email, password)
        : this.auth.signUp(displayName, email, password),
    );
  }

  protected async signInWithGoogle(): Promise<void> {
    this.error.set(null);
    await this.run(() => this.auth.signInWithGoogle());
  }

  /** Same success message whether or not the email has an account (see AuthService). */
  private async sendReset(email: string): Promise<void> {
    this.busy.set(true);
    this.resetSent.set(false);
    try {
      await this.auth.sendPasswordReset(email);
      this.resetSent.set(true);
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      await this.goOn();
    } catch (error) {
      this.error.set(await this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async errorMessage(error: unknown): Promise<string | null> {
    if (
      this.mode() !== 'signUp' ||
      authErrorCode(error) !== 'auth/password-does-not-meet-requirements'
    ) {
      return authErrorMessage(error);
    }
    // Firebase refused the password, so the policy may have changed since it was read:
    // read it again, then say exactly what is missing.
    await this.loadPolicy();
    const missing = missingRequirements(this.checks());
    return missing
      ? `Your password needs: ${missing}.`
      : "Your password doesn't meet the requirements. Try a longer one.";
  }

  private async loadPolicy(): Promise<void> {
    this.policyLoaded = true;
    this.policy.set(await this.auth.passwordPolicy());
  }

  private focusFirstInvalid(): void {
    const fields: FieldName[] = ['displayName', 'email', 'password'];
    const first = fields.find(
      (f) => this.form.controls[f].enabled && this.form.controls[f].invalid,
    );
    if (first) document.getElementById(`login-${first}`)?.focus();
  }
}
