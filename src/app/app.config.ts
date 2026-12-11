import { provideHttpClient, withFetch } from '@angular/common/http';
import {
  ApplicationConfig,
  ErrorHandler,
  inject,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withNavigationErrorHandler,
} from '@angular/router';
import { routes } from './app.routes';
import { AppErrorHandler } from './core/app-error-handler';
import { StaleChunkRecovery } from './core/stale-chunk';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Logs uncaught errors like the default, except cancellations (AbortError).
    { provide: ErrorHandler, useClass: AppErrorHandler },
    // withComponentInputBinding: route params such as :id arrive in the page as input()s.
    // A lazy page whose chunk is gone after a deploy: reload once, at the page asked for.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withNavigationErrorHandler((error) => {
        inject(StaleChunkRecovery).handle(error.error, error.url);
      }),
    ),
    provideHttpClient(withFetch()),
  ],
};
