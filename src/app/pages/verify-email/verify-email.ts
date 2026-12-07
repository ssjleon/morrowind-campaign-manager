import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { safeReturnUrl } from '../../core/auth.guard';
import { AuthService } from '../../core/auth.service';
import { Panel } from '../../shared/panel/panel';
import { VerifyEmailActions } from '../../shared/verify-email-actions/verify-email-actions';

/**
 * Where verifiedGuard sends unverified users. Explains what to do and, once the email
 * is verified, goes on to ?returnUrl (the page they were trying to open).
 */
@Component({
  selector: 'app-verify-email',
  imports: [Panel, RouterLink, VerifyEmailActions],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.scss',
})
export class VerifyEmailPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly returnUrl = safeReturnUrl(
    inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl'),
  );

  protected continue(): void {
    void this.router.navigateByUrl(this.returnUrl);
  }
}
