import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from './core/auth.service';
import { StaleChunkRecovery } from './core/stale-chunk';
import { Background } from './shared/background/background';
import { RulebooksMenu } from './shared/rulebooks-menu/rulebooks-menu';
import { VerifyEmailActions } from './shared/verify-email-actions/verify-email-actions';

@Component({
  imports: [RouterOutlet, RouterLink, VerifyEmailActions, Background, RulebooksMenu],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly staleChunks = inject(StaleChunkRecovery);
  private readonly router = inject(Router);
  protected readonly signingOut = signal(false);

  // toSignal turns the router's stream of navigation events into a signal of the current URL.
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /**
   * Pages with route data `{ fullWidth: true }` (the character sheet) use the whole page
   * width instead of main's $content-max-width. Read from the deepest route's own config,
   * like the background flag. `url()` is read so this updates on every navigation.
   */
  protected readonly fullWidth = computed(() => {
    this.url();
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) route = route.firstChild;
    return route.routeConfig?.data?.['fullWidth'] === true;
  });

  /** On every page for unverified users, except /verify-email, which says the same. */
  protected readonly showVerifyBanner = computed(
    () => this.auth.needsVerification() && !this.url().startsWith('/verify-email'),
  );

  // With <base href="/">, a plain "#main" link would go to "/#main" (the home page),
  // so move focus ourselves.
  protected skipToMain(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }

  protected async signOut(): Promise<void> {
    this.signingOut.set(true);
    try {
      await this.auth.signOut();
      await this.router.navigateByUrl('/');
    } finally {
      this.signingOut.set(false);
    }
  }
}
