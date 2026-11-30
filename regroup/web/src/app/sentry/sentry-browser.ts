/**
 * Sentry for the web app, in the browser only (launch-readiness S11).
 *
 * SDK: @sentry/browser 7.120.4, pinned. @sentry/angular has never supported
 * Angular 9 (its peer range starts at Angular 10, and 8.x needs TypeScript 4.9),
 * so this uses the plain browser SDK, the last major that still ships types for
 * TypeScript 3.8 (`typesVersions` "<4.9" in its package.json), plus our own
 * ErrorHandler (./sentry-error-handler.ts). Moving to Angular 10+ would allow
 * @sentry/angular; Angular 9's EOL is already a deferred item.
 *
 * On only in a production build for phoenix-cleanhouse with SENTRY_WEB_DSN set:
 * dev (`ng serve`), the e2e-emulator and the e2e-staging builds send nothing.
 * SENTRY_WEB_DSN is empty until the owner creates the Sentry project
 * (regroup/docs/operations/environment-and-secrets.md, "Sentry"). A DSN is not a
 * secret: it only lets a client send events, like the one in the mobile app.
 *
 * Privacy, as the mobile app (regroup/mobile/src/config/sentry.ts) but stricter:
 * no default PII, no default integrations (so no breadcrumbs of clicks, console,
 * XHR/fetch or navigation URLs, and no request URL, user agent or referrer), no
 * session tracking, no tracing, no replay, and every event rebuilt by the
 * allowlist in ./scrub.ts. Nothing identifies the user.
 */
import * as Sentry from '@sentry/browser';
import { dropBreadcrumb, scrubEvent } from './scrub';

/** The web project's DSN; empty means Sentry stays off. Owner input. */
export const SENTRY_WEB_DSN = '';

const PRODUCTION_PROJECT = 'phoenix-cleanhouse';
const TAG_KEYS = ['kind'];

export interface SentryEnvironment {
  production: boolean;
  firebaseConfig: { projectId: string };
}

/** The Sentry.init options, or null when this build must not report. */
export function browserSentryOptions(
  env: SentryEnvironment,
  dsn: string = SENTRY_WEB_DSN,
): Sentry.BrowserOptions | null {
  if (!dsn || !env.production || env.firebaseConfig.projectId !== PRODUCTION_PROJECT) {
    return null;
  }
  return {
    dsn,
    environment: 'production',
    defaultIntegrations: false,
    integrations: [
      Sentry.inboundFiltersIntegration(),
      Sentry.functionToStringIntegration(),
      Sentry.browserApiErrorsIntegration(),
      Sentry.globalHandlersIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    sendDefaultPii: false,
    autoSessionTracking: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: dropBreadcrumb,
    beforeSend: (event) => scrubEvent(event, { allowedTagKeys: TAG_KEYS }),
  };
}

/** Called from main.ts before bootstrap. Returns whether Sentry is on. */
export function initBrowserErrorReporting(env: SentryEnvironment): boolean {
  const options = browserSentryOptions(env);
  if (!options) {
    return false;
  }
  try {
    Sentry.init(options);
    return true;
  } catch (e) {
    // Called before bootstrap: reporting must never stop the site from starting.
    return false;
  }
}

/** Reports one error; a no-op when Sentry is off. Never throws. */
export function reportBrowserError(error: unknown, kind: string): void {
  try {
    if (!Sentry.getClient()) {
      return;
    }
    Sentry.captureException(error, { tags: { kind } });
  } catch (e) {
    // Reporting must never break the page.
  }
}
