import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { safeReturnUrl } from '../../core/auth.guard';
import { authErrorMessage } from '../../core/auth-errors';
import { AuthService, DISPLAY_NAME_MAX } from '../../core/auth.service';
import { Panel } from '../../shared/panel/panel';

/** 'reset' is the "Forgot password?" view, shown under the Sign in tab. */
type Mode = 'signIn' | 'signUp' | 'reset';
type Tab = 'signIn' | 'signUp';
type FieldName = 'displayName' | 'email' | 'password';

const MIN_PASSWORD = 6; // Firebase Auth's minimum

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
  protected readonly minPassword = MIN_PASSWORD;
  protected readonly maxName = DISPLAY_NAME_MAX;

  protected readonly form = inject(NonNullableFormBuilder).group({
    displayName: [
      { value: '', disabled: true }, // only used when creating an account
      [Validators.required, Validators.maxLength(DISPLAY_NAME_MAX), Validators.pattern(/\S/)],
    ],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD)]],
  });

  protected setMode(mode: Mode): void {
    const leavingReset = this.mode() === 'reset';
    this.mode.set(mode);
    this.error.set(null);
    this.submitted.set(false);
    this.resetSent.set(false);
    // Disabled controls are left out of validation, so each view checks only its own fields.
    const { displayName, password } = this.form.controls;
    if (mode === 'signUp') displayName.enable();
    else displayName.disable();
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
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl));
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  private focusFirstInvalid(): void {
    const fields: FieldName[] = ['displayName', 'email', 'password'];
    const first = fields.find(
      (f) => this.form.controls[f].enabled && this.form.controls[f].invalid,
    );
    if (first) document.getElementById(`login-${first}`)?.focus();
  }
}
