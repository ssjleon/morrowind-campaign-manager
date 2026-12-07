import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { safeReturnUrl } from '../../core/auth.guard';
import { authErrorMessage } from '../../core/auth-errors';
import { AuthService, DISPLAY_NAME_MAX } from '../../core/auth.service';
import { Panel } from '../../shared/panel/panel';

type Mode = 'signIn' | 'signUp';
type FieldName = 'displayName' | 'email' | 'password';

const MIN_PASSWORD = 6; // Firebase Auth's minimum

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
    this.mode.set(mode);
    this.error.set(null);
    this.submitted.set(false);
    const name = this.form.controls.displayName;
    if (mode === 'signUp') name.enable();
    else name.disable();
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
    return this.mode() === 'signIn' ? 'signUp' : 'signIn';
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
