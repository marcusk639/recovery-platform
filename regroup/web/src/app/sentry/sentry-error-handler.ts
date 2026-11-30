import { ErrorHandler, Inject, Injectable, PLATFORM_ID, Provider } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { reportBrowserError } from './sentry-browser';

/**
 * Angular's ErrorHandler plus a Sentry report (./sentry-browser.ts). It still
 * logs to the console as the default handler does. Under SSR it only logs: the
 * browser SDK is never initialized on the server, and the ssr function reports
 * its own failures (regroup/web/functions/src/sentry.ts).
 */
@Injectable()
export class SentryErrorHandler extends ErrorHandler {
  constructor(@Inject(PLATFORM_ID) private readonly platformId: object) {
    super();
  }

  handleError(error: unknown): void {
    super.handleError(error);
    if (isPlatformBrowser(this.platformId)) {
      reportBrowserError(unwrapRejection(error), 'angular');
    }
  }
}

/** Zone.js wraps an unhandled promise rejection; report the reason itself. */
export function unwrapRejection(error: unknown): unknown {
  if (error && typeof error === 'object' && 'rejection' in error) {
    const rejection = (error as { rejection?: unknown }).rejection;
    if (rejection !== undefined) {
      return rejection;
    }
  }
  return error;
}

export const errorReportingProviders: Provider[] = [
  { provide: ErrorHandler, useClass: SentryErrorHandler },
];
