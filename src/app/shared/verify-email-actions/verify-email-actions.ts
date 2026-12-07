import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { authErrorMessage } from '../../core/auth-errors';
import { AuthService } from '../../core/auth.service';

/**
 * The two buttons for an unverified user, used by the banner and the /verify-email page:
 * - "Resend email", disabled with a countdown for a minute after each email,
 * - "I've verified", which reloads the user from Firebase.
 * Emits `verified` when the reload shows the email is now verified.
 */
@Component({
  selector: 'app-verify-email-actions',
  templateUrl: './verify-email-actions.html',
  styleUrl: './verify-email-actions.scss',
})
export class VerifyEmailActions {
  private readonly auth = inject(AuthService);
  readonly verified = output<void>();

  protected readonly busy = signal<'resend' | 'check' | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  // `now` is updated every second only while the cooldown runs, to drive the countdown.
  private readonly now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  protected readonly secondsLeft = computed(() =>
    Math.max(0, Math.ceil((this.auth.resendAvailableAt() - this.now()) / 1000)),
  );

  constructor() {
    this.startCountdown();
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  protected async resend(): Promise<void> {
    this.busy.set('resend');
    this.clearMessages();
    try {
      if (await this.auth.sendVerificationEmail()) {
        this.status.set('Email sent. Check your inbox, and your spam folder too.');
      }
      this.startCountdown();
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(null);
    }
  }

  protected async checkVerified(): Promise<void> {
    this.busy.set('check');
    this.clearMessages();
    try {
      const user = await this.auth.refreshUser();
      if (user?.emailVerified) {
        this.verified.emit();
      } else {
        this.status.set(
          "Your email isn't verified yet. Open the link in the email we sent, then try again.",
        );
      }
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(null);
    }
  }

  private clearMessages(): void {
    this.status.set(null);
    this.error.set(null);
  }

  private startCountdown(): void {
    clearInterval(this.timer);
    this.now.set(Date.now());
    if (this.secondsLeft() === 0) return;
    this.timer = setInterval(() => {
      this.now.set(Date.now());
      if (this.secondsLeft() === 0) clearInterval(this.timer);
    }, 1000);
  }
}
